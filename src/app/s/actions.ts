"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashPin, randomKey, sha256, verifyPin } from "@/lib/crypto";
import { defaultPinFromPhone } from "@/lib/phone";
import { isEasyPin } from "@/lib/pin";
import { findStudentByRoll } from "@/lib/roll";
import { clearStudentSession, getDeviceKey, requireStudent, setDeviceKey, setStudentSession } from "@/lib/student-session";
import type { ActionState } from "@/components/ui";

const MAX_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
/** How many phones one student may be logged in on at the same time. */
const MAX_STUDENT_PHONES = 3;

/** "Android phone · Chrome", for the office's list of a student's phones. */
async function deviceName() {
  const ua = (await headers()).get("user-agent") ?? "";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android phone" : /Windows/.test(ua) ? "Windows computer" : /Mac OS/.test(ua) ? "Mac" : "Phone";
  const browser = /EdgA?\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return browser ? `${os} · ${browser}` : os;
}

/**
 * Roll number + PIN sign-in. Each sign-in on a new phone registers it, up to MAX_STUDENT_PHONES per student;
 * after that the office has to remove one first. A phone can belong to one student only (so a friend can't check
 * in for someone from their own phone).
 */
export async function studentSignIn(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const rollNo = String(formData.get("roll_no") ?? "").trim();
  const pin = String(formData.get("pin") ?? "").trim();
  if (!rollNo || !/^\d{4,8}$/.test(pin)) return { error: "Enter your roll number and PIN." };

  const db = createAdminClient();
  // Dots, spaces, dashes and capitals in the roll number don't matter (AEMB.STIB1201C = aembstib1201c).
  const student = await findStudentByRoll<{
    id: string;
    roll_no: string;
    active: boolean;
    pin_hash: string | null;
    pin_failed_count: number;
    pin_locked_until: string | null;
  }>(db, rollNo, "id, active, pin_hash, pin_failed_count, pin_locked_until");

  // Same message for unknown roll number and wrong PIN.
  const wrong: ActionState = { error: "Wrong roll number or PIN." };
  if (!student || !student.active) return wrong;
  if (!student.pin_hash) return { error: "No PIN set for you yet. Ask the office for your PIN." };

  if (student.pin_locked_until && new Date(student.pin_locked_until) > new Date()) {
    const mins = Math.ceil((new Date(student.pin_locked_until).getTime() - Date.now()) / 60000);
    return { error: `Too many wrong attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.` };
  }

  if (!(await verifyPin(pin, student.pin_hash))) {
    const failed = student.pin_failed_count + 1;
    const lock = failed >= MAX_ATTEMPTS;
    await db
      .from("students")
      .update({
        pin_failed_count: lock ? 0 : failed,
        pin_locked_until: lock ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null,
      })
      .eq("id", student.id);
    return lock ? { error: `Too many wrong attempts. Try again in ${LOCK_MINUTES} minutes.` } : wrong;
  }
  await db.from("students").update({ pin_failed_count: 0, pin_locked_until: null }).eq("id", student.id);

  // ---- Phone lock ----
  const existingKey = await getDeviceKey();
  const existingHash = existingKey ? sha256(existingKey) : null;

  const { data: phones } = await db
    .from("devices")
    .select("id, device_key_hash")
    .eq("kind", "student")
    .eq("student_id", student.id)
    .is("revoked_at", null);

  // This phone is already one of theirs.
  const known = (phones ?? []).find((d) => existingHash && d.device_key_hash === existingHash);
  if (known) {
    await setStudentSession(student.id, known.id);
    redirect("/s");
  }
  if ((phones ?? []).length >= MAX_STUDENT_PHONES) {
    return {
      error: `Your account is already used on ${MAX_STUDENT_PHONES} phones. Ask the office to remove an old phone, then log in again.`,
    };
  }

  // A new phone for this student. Refuse if this phone already belongs to another student.
  if (existingHash) {
    const { data: other } = await db
      .from("devices")
      .select("student_id")
      .eq("device_key_hash", existingHash)
      .is("revoked_at", null)
      .maybeSingle();
    if (other && other.student_id !== student.id) {
      return { error: "This phone is already registered to another student. Each student must use their own phone." };
    }
  }

  // Fresh key for every new registration (old revoked rows keep their hashes).
  const key = randomKey();
  const { data: device, error } = await db
    .from("devices")
    .insert({ kind: "student", student_id: student.id, device_key_hash: sha256(key), name: await deviceName() })
    .select("id")
    .single();
  if (error || !device) return { error: "Could not register this phone. Try again." };

  await setDeviceKey(key);
  await setStudentSession(student.id, device.id);
  redirect("/s");
}

export async function studentSignOut() {
  await clearStudentSession();
  redirect("/s/login");
}

/**
 * Student changes their own PIN (signed in on their registered phone). Needs the current PIN; wrong attempts
 * count towards the same 5-tries lock as sign-in. The new PIN can't be the default (parent's phone) or easy to guess.
 */
export async function changeStudentPin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { student: me } = await requireStudent();
  const current = String(formData.get("current_pin") ?? "").trim();
  const next = String(formData.get("new_pin") ?? "").trim();
  const confirm = String(formData.get("confirm_pin") ?? "").trim();

  if (!/^\d{4,8}$/.test(current)) return { error: "Enter your current PIN." };
  if (!/^\d{6}$/.test(next)) return { error: "Your new PIN must be exactly 6 digits." };
  if (next !== confirm) return { error: "The two new PINs don't match." };

  const db = createAdminClient();
  const { data: student } = await db
    .from("students")
    .select("id, parent_phone, pin_hash, pin_failed_count, pin_locked_until")
    .eq("id", me.id)
    .single();
  if (!student?.pin_hash) return { error: "No PIN set for you yet. Ask the office." };

  if (student.pin_locked_until && new Date(student.pin_locked_until) > new Date()) {
    const mins = Math.ceil((new Date(student.pin_locked_until).getTime() - Date.now()) / 60000);
    return { error: `Too many wrong attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.` };
  }
  if (!(await verifyPin(current, student.pin_hash))) {
    const failed = student.pin_failed_count + 1;
    const lock = failed >= MAX_ATTEMPTS;
    await db
      .from("students")
      .update({
        pin_failed_count: lock ? 0 : failed,
        pin_locked_until: lock ? new Date(Date.now() + LOCK_MINUTES * 60000).toISOString() : null,
      })
      .eq("id", student.id);
    return { error: lock ? `Too many wrong attempts. Try again in ${LOCK_MINUTES} minutes.` : "Your current PIN is wrong." };
  }

  if (next === current) return { error: "Your new PIN must be different from the current one." };
  if (next === defaultPinFromPhone(student.parent_phone)) {
    return { error: "Don't use your parent's phone number. Choose a PIN others can't guess." };
  }
  if (isEasyPin(next)) return { error: "That PIN is too easy to guess (like 111111 or 123456). Choose another." };

  const { error } = await db
    .from("students")
    .update({ pin_hash: await hashPin(next), pin_set_at: new Date().toISOString(), pin_failed_count: 0, pin_locked_until: null })
    .eq("id", student.id);
  if (error) return { error: "Could not save your new PIN. Try again." };
  return { ok: "PIN changed. Use your new PIN next time you log in." };
}

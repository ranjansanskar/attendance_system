"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { defaultPinFromPhone, normalizePhone } from "@/lib/phone";
import { generatePin, hashPin } from "@/lib/crypto";
import type { ActionState } from "@/components/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { appOrigin, queueLoginDetails, sendNowFor, whatsappBlocked, type LoginStudent } from "@/lib/notifications";
import { usesDefaultPin } from "@/lib/pin";

const phone = z.string().transform((v, ctx) => {
  const n = normalizePhone(v);
  if (!n) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `"${v}" is not a valid phone number` });
    return z.NEVER;
  }
  return n;
});

const StudentSchema = z.object({
  roll_no: z.string().trim().min(1, "Roll number is required").max(30),
  name: z.string().trim().min(1, "Name is required").max(100),
  parent_name: z.string().trim().max(100).optional(),
  parent_phone: phone,
  student_phone: phone.optional(),
  checkin_method: z.enum(["phone", "kiosk"]),
  batch_ids: z.array(z.string().uuid()),
});

function parseStudent(formData: FormData) {
  return StudentSchema.safeParse({
    roll_no: formData.get("roll_no"),
    name: formData.get("name"),
    parent_name: formData.get("parent_name") || undefined,
    parent_phone: formData.get("parent_phone"),
    student_phone: formData.get("student_phone") || undefined,
    checkin_method: formData.get("checkin_method"),
    batch_ids: formData.getAll("batch_ids"),
  });
}

/** Default PIN fields for a new student: the first 6 digits of the parent's phone (see defaultPinFromPhone). */
async function defaultPinFields(parentPhone: string) {
  const pin = defaultPinFromPhone(parentPhone);
  return pin ? { pin_hash: await hashPin(pin), pin_set_at: new Date().toISOString() } : {};
}

function dbError(message: string): ActionState {
  if (message.includes("students_roll_no_key")) return { error: "Another student already has that roll number." };
  return { error: message };
}

type Supabase = Awaited<ReturnType<typeof requireAdmin>>["supabase"];

async function setBatches(supabase: Supabase, studentId: string, batchIds: string[]) {
  const del = await supabase.from("student_batches").delete().eq("student_id", studentId);
  if (del.error) return del.error.message;
  if (batchIds.length === 0) return null;
  const ins = await supabase
    .from("student_batches")
    .insert(batchIds.map((batch_id) => ({ student_id: studentId, batch_id })));
  return ins.error?.message ?? null;
}

export async function createStudent(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase, staff } = await requireAdmin();
  const parsed = parseStudent(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { batch_ids, ...fields } = parsed.data;

  const { data, error } = await supabase
    .from("students")
    .insert({ ...fields, ...(await defaultPinFields(fields.parent_phone)) })
    .select("id")
    .single();
  if (error) return dbError(error.message);

  const batchError = await setBatches(supabase, data.id, batch_ids);
  if (batchError) return { error: `Student saved, but batches failed: ${batchError}` };

  // WhatsApp the login details (roll number + default PIN) to the parent and the student's own number.
  const pin = defaultPinFromPhone(fields.parent_phone);
  const db = createAdminClient();
  if (pin && !(await whatsappBlocked(db))) {
    const { data: st } = await db.from("students").select("pin_set_at").eq("id", data.id).single();
    await queueLoginDetails(
      db,
      [{ id: data.id, name: fields.name, roll_no: fields.roll_no, parent_phone: fields.parent_phone, student_phone: fields.student_phone ?? null, pin, pin_set_at: st?.pin_set_at ?? null }],
      { createdBy: staff.id, origin: await appOrigin() },
    );
    await sendNowFor(db, [data.id]);
  }

  revalidatePath("/admin/students");
  redirect(`/admin/students/${data.id}`);
}

export async function updateStudent(id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = parseStudent(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { batch_ids, ...fields } = parsed.data;

  const { error } = await supabase
    .from("students")
    .update({ ...fields, parent_name: fields.parent_name ?? null, student_phone: fields.student_phone ?? null })
    .eq("id", id);
  if (error) return dbError(error.message);

  const batchError = await setBatches(supabase, id, batch_ids);
  if (batchError) return { error: `Saved, but batches failed: ${batchError}` };

  revalidatePath("/admin/students");
  revalidatePath(`/admin/students/${id}`);
  return { ok: "Saved." };
}

export async function setStudentActive(id: string, active: boolean) {
  const { supabase } = await requireAdmin();
  await supabase.from("students").update({ active }).eq("id", id);
  revalidatePath("/admin/students");
  revalidatePath(`/admin/students/${id}`);
}

export type PinResult = { pin?: string; error?: string; whatsapp?: string } | undefined;

/** Creates a new 6-digit PIN for one student. Shown once to the admin; only the hash is stored. */
export async function resetStudentPin(id: string, _prev: PinResult): Promise<PinResult> {
  const { supabase, staff } = await requireAdmin();
  const pin = generatePin();
  const pinSetAt = new Date().toISOString();
  const { error } = await supabase
    .from("students")
    .update({ pin_hash: await hashPin(pin), pin_set_at: pinSetAt, pin_failed_count: 0, pin_locked_until: null })
    .eq("id", id);
  if (error) return { error: error.message };

  // Also WhatsApp the new PIN, so the office doesn't have to read it out.
  const db = createAdminClient();
  const blocked = await whatsappBlocked(db);
  let whatsapp = blocked ?? undefined;
  if (!blocked) {
    const { data: st } = await db.from("students").select("id, name, roll_no, parent_phone, student_phone").eq("id", id).single();
    if (st) {
      const q = await queueLoginDetails(db, [{ ...(st as Omit<LoginStudent, "pin" | "pin_set_at">), pin, pin_set_at: pinSetAt }], {
        createdBy: staff.id,
        origin: await appOrigin(),
      });
      await sendNowFor(db, [id]);
      whatsapp = q.messages ? `Also sent by WhatsApp (${q.messages} message${q.messages === 1 ? "" : "s"}).` : undefined;
    }
  }
  revalidatePath(`/admin/students/${id}`);
  return { pin, whatsapp };
}

/** WhatsApps login details (roll number + default PIN) for one student. Only while they still use the default PIN. */
export async function sendLoginDetails(id: string, _prev: ActionState): Promise<ActionState> {
  const { staff } = await requireAdmin();
  const db = createAdminClient();
  const blocked = await whatsappBlocked(db);
  if (blocked) return { error: blocked };
  const { data: st } = await db
    .from("students")
    .select("id, name, roll_no, parent_phone, student_phone, pin_hash, pin_set_at, active")
    .eq("id", id)
    .single();
  if (!st?.active) return { error: "This student is inactive." };
  const pin = defaultPinFromPhone(st.parent_phone);
  if (!pin || !(await usesDefaultPin(st.parent_phone, st.pin_hash))) {
    return { error: "This student's PIN has been changed, so it can't be sent. Use Reset PIN: the new PIN is WhatsApped automatically." };
  }
  const q = await queueLoginDetails(db, [{ ...st, pin }], { createdBy: staff.id, origin: await appOrigin() });
  await sendNowFor(db, [id]);
  revalidatePath(`/admin/students/${id}`);
  return q.messages
    ? { ok: `Login details sent by WhatsApp (${q.messages} message${q.messages === 1 ? "" : "s"}).` }
    : { ok: "These login details were already sent." };
}

/**
 * WhatsApps login details to every active student who hasn't been sent them yet and still uses the default PIN.
 * Messages go out over the next few minutes (the 5-minute job sends up to 100 at a time).
 */
export async function sendLoginDetailsToAll(_prev: ActionState): Promise<ActionState> {
  const { staff } = await requireAdmin();
  const db = createAdminClient();
  const blocked = await whatsappBlocked(db);
  if (blocked) return { error: blocked };
  const { data } = await db
    .from("students")
    .select("id, name, roll_no, parent_phone, student_phone, pin_hash, pin_set_at")
    .eq("active", true)
    .is("login_sent_at", null);
  const ready: LoginStudent[] = [];
  let changedPin = 0;
  for (const st of data ?? []) {
    const pin = defaultPinFromPhone(st.parent_phone);
    if (pin && (await usesDefaultPin(st.parent_phone, st.pin_hash))) ready.push({ ...st, pin });
    else changedPin++;
  }
  if (ready.length === 0) {
    return { ok: changedPin ? `Nobody to send to: ${changedPin} student(s) have changed their PIN.` : "Everyone has already been sent their login details." };
  }
  const q = await queueLoginDetails(db, ready, { createdBy: staff.id, origin: await appOrigin() });
  revalidatePath("/admin/students");
  return {
    ok:
      `Login details queued for ${ready.length} student${ready.length === 1 ? "" : "s"} (${q.messages} WhatsApp messages). They go out over the next few minutes.` +
      (changedPin ? ` Skipped ${changedPin} who changed their PIN (use Reset PIN for them).` : ""),
  };
}

/** Removes one of the student's phones (lost or old phone). Logs them out on that phone only. */
export async function removeStudentDevice(id: string, deviceId: string) {
  const { supabase } = await requireAdmin();
  await supabase
    .from("devices")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", deviceId)
    .eq("student_id", id)
    .eq("kind", "student")
    .is("revoked_at", null);
  revalidatePath(`/admin/students/${id}`);
}

/** Unlinks all of the student's phones. Logs them out everywhere. */
export async function resetStudentPhone(id: string) {
  const { supabase } = await requireAdmin();
  await supabase
    .from("devices")
    .update({ revoked_at: new Date().toISOString() })
    .eq("student_id", id)
    .eq("kind", "student")
    .is("revoked_at", null);
  revalidatePath(`/admin/students/${id}`);
}

export type BulkPinResult = { pins?: { roll_no: string; name: string; pin: string }[]; error?: string } | undefined;

/** Generates PINs for every active student who doesn't have one yet, for printing PIN slips. */
export async function generateMissingPins(_prev: BulkPinResult): Promise<BulkPinResult> {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase
    .from("students")
    .select("id, roll_no, name")
    .eq("active", true)
    .is("pin_hash", null);
  if (error) return { error: error.message };
  if (!data?.length) return { error: "Every active student already has a PIN. Reset individual PINs from a student's page." };

  const pins: { roll_no: string; name: string; pin: string }[] = [];
  for (const s of data) {
    const pin = generatePin();
    const { error: upErr } = await supabase
      .from("students")
      .update({ pin_hash: await hashPin(pin), pin_set_at: new Date().toISOString() })
      .eq("id", s.id)
      .is("pin_hash", null);
    if (!upErr) pins.push({ roll_no: s.roll_no, name: s.name, pin });
  }
  pins.sort((a, b) => a.roll_no.localeCompare(b.roll_no, undefined, { numeric: true }));
  revalidatePath("/admin/students");
  return { pins };
}

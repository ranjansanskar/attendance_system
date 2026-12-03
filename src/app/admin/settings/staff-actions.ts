"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { isTopRole, manageableRoles, requireAdmin, requireStaff, requireTop } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { env } from "@/lib/env";
import type { ActionState } from "@/components/ui";

/*
 * Who can do what with logins:
 *   boss, director (equal) — add/remove any login, change anyone's password
 *   admin                  — add/remove teacher and kiosk logins; change only their own password
 *   teacher                — change only their own password
 * Nobody removes themselves, and the last boss/director can't be removed.
 */

const NewStaff = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
  role: z.enum(["boss", "director", "admin", "teacher", "kiosk"]),
});

/** Creates a login (Supabase Auth user) and its staff row. */
export async function addStaff(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { staff: me } = await requireAdmin();
  const parsed = NewStaff.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, email, password, role } = parsed.data;
  if (!manageableRoles(me.role).includes(role)) return { error: "Only a boss or director can add that kind of login." };

  const db = createAdminClient();
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) {
    return { error: error?.message.includes("already") ? "An account with this email already exists." : (error?.message ?? "Failed") };
  }
  const { error: staffError } = await db.from("staff").insert({ id: data.user.id, name, role });
  if (staffError) {
    await db.auth.admin.deleteUser(data.user.id);
    return { error: staffError.message };
  }
  revalidatePath("/admin/settings");
  return { ok: `${name} can now log in with ${email}.` };
}

/** Deletes the login entirely (the staff row goes with it). Attendance they marked keeps a blank "marked by". */
export async function removeStaff(id: string) {
  const { staff: me } = await requireAdmin();
  if (id === me.id) return;
  const db = createAdminClient();
  const { data: target } = await db.from("staff").select("role").eq("id", id).maybeSingle();
  if (!target || !manageableRoles(me.role).includes(target.role)) return;
  if (isTopRole(target.role)) {
    const { count } = await db.from("staff").select("id", { count: "exact", head: true }).in("role", ["boss", "director"]);
    if ((count ?? 0) <= 1) return; // never remove the last boss/director
  }
  await db.auth.admin.deleteUser(id);
  revalidatePath("/admin/settings");
}

const NewPassword = z.string().min(8, "Password must be at least 8 characters.").max(72, "Password is too long.");

/** Boss/director sets anyone's password (e.g. forgotten). */
export async function resetStaffPassword(id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireTop();
  const parsed = NewPassword.safeParse(formData.get("password"));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const db = createAdminClient();
  const { data: target } = await db.from("staff").select("id").eq("id", id).maybeSingle();
  if (!target) return { error: "Login not found." };
  const { error } = await db.auth.admin.updateUserById(id, { password: parsed.data });
  return error ? { error: error.message } : { ok: "Password changed." };
}

/** Anyone signed in to the admin panel changes their own password (needs the current one). */
export async function changeOwnPassword(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { user } = await requireStaff();
  const current = String(formData.get("current_password") ?? "");
  const next = NewPassword.safeParse(formData.get("new_password"));
  if (!current) return { error: "Enter your current password." };
  if (!next.success) return { error: next.error.issues[0].message };
  if (next.data !== formData.get("confirm_password")) return { error: "The two new passwords don't match." };
  if (next.data === current) return { error: "Choose a password different from the current one." };
  if (!user.email) return { error: "This login has no email address." };

  // Check the current password with a throwaway client, so the real session isn't touched.
  const check = createClient(env.supabaseUrl, env.supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: wrong } = await check.auth.signInWithPassword({ email: user.email, password: current });
  if (wrong) return { error: "Your current password is wrong." };
  await check.auth.signOut();

  const { error } = await createAdminClient().auth.admin.updateUserById(user.id, { password: next.data });
  return error ? { error: error.message } : { ok: "Password changed. Use the new one next time you log in." };
}

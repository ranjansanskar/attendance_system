"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionState } from "@/components/ui";

const NewStaff = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
  role: z.enum(["admin", "teacher", "kiosk"]),
});

/** Creates a login (Supabase Auth user) and its staff row. */
export async function addStaff(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = NewStaff.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { name, email, password, role } = parsed.data;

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
  const { staff } = await requireAdmin();
  if (id === staff.id) return;
  await createAdminClient().auth.admin.deleteUser(id);
  revalidatePath("/admin/settings");
}

const ResetPassword = z.object({ password: z.string().min(8).max(72) });

export async function resetStaffPassword(id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = ResetPassword.safeParse({ password: formData.get("password") });
  if (!parsed.success) return { error: "Password must be at least 8 characters." };
  const { error } = await createAdminClient().auth.admin.updateUserById(id, { password: parsed.data.password });
  return error ? { error: error.message } : { ok: "Password changed." };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canAccessBatch, isAdminRole, requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { markManually } from "@/lib/checkin";
import { todayIST } from "@/lib/time";

const TEACHER_MAX_DAYS_BACK = 7;

const Schema = z.object({
  batch_id: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  student_id: z.string().uuid(),
  status: z.enum(["present", "late", "absent", "clear"]),
  note: z.string().trim().max(200).optional(),
});

/**
 * Teacher/admin override for one student. Teachers can correct the last 7 days; admins any past date.
 * Errors are shown by redirecting back with ?error=… (the panel is plain HTML forms).
 */
export async function markAttendance(formData: FormData) {
  const { staff } = await requireStaff();
  const parsed = Schema.safeParse({
    batch_id: formData.get("batch_id"),
    date: formData.get("date"),
    student_id: formData.get("student_id"),
    status: formData.get("status"),
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) return;
  const { batch_id, date, student_id, status, note } = parsed.data;

  const today = todayIST();
  if (date > today) return;
  const daysBack = (Date.parse(today) - Date.parse(date)) / 86_400_000;
  if (!isAdminRole(staff.role) && daysBack > TEACHER_MAX_DAYS_BACK) return;
  // Teachers may mark only the batches assigned to them.
  if (!(await canAccessBatch(batch_id))) return;

  const db = createAdminClient();
  // The student must belong to this batch.
  const { data: member } = await db
    .from("student_batches")
    .select("student_id")
    .eq("batch_id", batch_id)
    .eq("student_id", student_id)
    .maybeSingle();
  if (!member) return;

  await markManually(db, {
    batchId: batch_id,
    date,
    studentId: student_id,
    status: status === "clear" ? null : status,
    staffId: staff.id,
    note: note ?? null,
  });
  revalidatePath("/admin/today");
}

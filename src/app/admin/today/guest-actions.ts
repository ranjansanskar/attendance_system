"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { canAccessBatch, isAdminRole, requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSession } from "@/lib/checkin";
import { todayIST } from "@/lib/time";

/**
 * Guests: a student attending another batch's class as an additional class. Only a teacher of the visiting batch
 * (or an admin) can add, mark, approve or reject a guest. Guest records never affect any batch's counts.
 */

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const TEACHER_MAX_DAYS_BACK = 7;
const MAX_DAYS_AHEAD = 30;

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

function refresh() {
  revalidatePath("/admin/today");
  revalidatePath("/admin");
}

async function isMember(db: ReturnType<typeof createAdminClient>, batchId: string, studentId: string) {
  const { data } = await db.from("student_batches").select("student_id").eq("batch_id", batchId).eq("student_id", studentId).maybeSingle();
  return !!data;
}

/** Adds a guest for one class (today or a future date). A check-in already waiting for approval is approved. */
export async function addGuest(formData: FormData) {
  const { staff } = await requireStaff();
  const p = z
    .object({ batch_id: uuid, student_id: uuid, date: day })
    .safeParse({ batch_id: formData.get("batch_id"), student_id: formData.get("student_id"), date: formData.get("date") });
  if (!p.success) return;
  const { batch_id, student_id, date } = p.data;
  const today = todayIST();
  const earliest = addDays(today, isAdminRole(staff.role) ? -365 : -TEACHER_MAX_DAYS_BACK);
  if (date < earliest || date > addDays(today, MAX_DAYS_AHEAD)) return;
  if (!(await canAccessBatch(batch_id))) return;

  const db = createAdminClient();
  const { data: student } = await db.from("students").select("id").eq("id", student_id).eq("active", true).maybeSingle();
  if (!student || (await isMember(db, batch_id, student_id))) return;

  await db
    .from("batch_guests")
    .upsert({ batch_id, student_id, session_date: date, added_by: staff.id }, { onConflict: "batch_id,student_id,session_date", ignoreDuplicates: true });

  const { data: session } = await db.from("batch_sessions").select("id").eq("batch_id", batch_id).eq("session_date", date).maybeSingle();
  if (session) {
    await db
      .from("attendance")
      .update({ guest_status: "approved", reviewed_by: staff.id, reviewed_at: new Date().toISOString() })
      .eq("session_id", session.id)
      .eq("student_id", student_id)
      .eq("guest_status", "pending");
  }
  refresh();
}

/** Removes a guest who hasn't checked in. (A recorded visit stays; reject it instead.) */
export async function removeGuest(formData: FormData) {
  await requireStaff();
  const id = uuid.safeParse(formData.get("guest_id"));
  if (!id.success) return;
  const db = createAdminClient();
  const { data: g } = await db.from("batch_guests").select("id, batch_id").eq("id", id.data).maybeSingle();
  if (!g || !(await canAccessBatch(g.batch_id))) return;
  await db.from("batch_guests").delete().eq("id", g.id);
  refresh();
}

/** Teacher marks an added guest present (e.g. no phone). Counted at once as an additional class. */
export async function markGuestPresent(formData: FormData) {
  const { staff } = await requireStaff();
  const p = z
    .object({ batch_id: uuid, student_id: uuid, date: day })
    .safeParse({ batch_id: formData.get("batch_id"), student_id: formData.get("student_id"), date: formData.get("date") });
  if (!p.success) return;
  const { batch_id, student_id, date } = p.data;
  const today = todayIST();
  if (date > today) return;
  if (!isAdminRole(staff.role) && date < addDays(today, -TEACHER_MAX_DAYS_BACK)) return;
  if (!(await canAccessBatch(batch_id))) return;

  const db = createAdminClient();
  const { data: invited } = await db
    .from("batch_guests")
    .select("id")
    .eq("batch_id", batch_id)
    .eq("student_id", student_id)
    .eq("session_date", date)
    .maybeSingle();
  if (!invited || (await isMember(db, batch_id, student_id))) return;

  const session = await getSession(db, batch_id, date);
  if (session.status !== "scheduled") return;
  const now = new Date().toISOString();
  await db.from("attendance").upsert(
    {
      session_id: session.id,
      student_id,
      status: "present",
      method: "teacher",
      marked_by: staff.id,
      checked_in_at: now,
      guest_status: "approved",
      reviewed_by: staff.id,
      reviewed_at: now,
    },
    { onConflict: "session_id,student_id", ignoreDuplicates: true },
  );
  refresh();
}

/** Approve or reject a guest check-in (one that wasn't added first, or change an earlier decision). */
export async function reviewGuest(formData: FormData) {
  const { staff } = await requireStaff();
  const p = z
    .object({ attendance_id: uuid, decision: z.enum(["approve", "reject"]) })
    .safeParse({ attendance_id: formData.get("attendance_id"), decision: formData.get("decision") });
  if (!p.success) return;

  const db = createAdminClient();
  const { data: rec } = await db
    .from("attendance")
    .select("id, guest_status, batch_sessions!inner(batch_id)")
    .eq("id", p.data.attendance_id)
    .maybeSingle();
  const batchId = (rec as unknown as { batch_sessions: { batch_id: string } } | null)?.batch_sessions.batch_id;
  if (!rec || !rec.guest_status || !batchId || !(await canAccessBatch(batchId))) return;

  await db
    .from("attendance")
    .update({
      guest_status: p.data.decision === "approve" ? "approved" : "rejected",
      reviewed_by: staff.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", rec.id);
  refresh();
}

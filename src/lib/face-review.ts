import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allowedBatchIds } from "@/lib/auth";

/**
 * Students whose self-registered faces the signed-in staff member may review: null = everyone (admin),
 * else the students of the teacher's own batches (not guests visiting them).
 */
export async function reviewableStudentIds(db: SupabaseClient): Promise<string[] | null> {
  const scope = await allowedBatchIds();
  if (scope === null) return null;
  if (scope.length === 0) return [];
  const { data } = await db.from("student_batches").select("student_id").in("batch_id", scope);
  return [...new Set((data ?? []).map((r) => r.student_id as string))];
}

export async function canReviewStudent(db: SupabaseClient, studentId: string): Promise<boolean> {
  const ids = await reviewableStudentIds(db);
  return ids === null || ids.includes(studentId);
}

/** Number of face registrations waiting for this staff member's review. */
export async function pendingFaceRequestCount(db: SupabaseClient): Promise<number> {
  const ids = await reviewableStudentIds(db);
  if (ids && ids.length === 0) return 0;
  let q = db.from("face_requests").select("id", { count: "exact", head: true }).eq("status", "pending");
  if (ids) q = q.in("student_id", ids);
  const { count } = await q;
  return count ?? 0;
}

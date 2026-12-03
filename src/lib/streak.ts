import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

type Row = { status: "present" | "late" | "absent"; batch_sessions: { session_date: string } };

/**
 * How many classes in a row the student has attended (present or late), counting back from the latest one
 * until the first absence. Every past class has a record (the cron job marks no-shows absent), and holidays or
 * cancelled classes have none, so they neither count nor break the streak. Looks at the last 150 records.
 */
export async function attendanceStreak(db: SupabaseClient, studentId: string): Promise<number> {
  const { data } = await db
    .from("attendance")
    .select("status, batch_sessions!inner(session_date)")
    .eq("student_id", studentId)
    .is("guest_status", null) // own classes only; guest visits are additional classes
    .order("created_at", { ascending: false })
    .limit(150);

  // created_at can be out of order when a teacher fixes an old day, so sort by the class date.
  // On a day with two classes, an absence sorts first, so a missed class that day ends the streak.
  const rows = ((data ?? []) as unknown as Row[]).sort(
    (a, b) =>
      b.batch_sessions.session_date.localeCompare(a.batch_sessions.session_date) ||
      Number(b.status === "absent") - Number(a.status === "absent"),
  );

  let streak = 0;
  for (const r of rows) {
    if (r.status === "absent") break;
    streak++;
  }
  return streak;
}

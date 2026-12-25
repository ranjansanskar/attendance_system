import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClassOverride, DayOverrides } from "@/lib/schedule";

/**
 * Rescheduled and extra classes on a date: batch_sessions rows that carry their own timing.
 * Returns an empty map before migration 0019 has run (the columns don't exist yet), so callers
 * simply fall back to the weekly timetable.
 */
export async function loadOverrides(db: SupabaseClient, date: string, batchIds?: string[]): Promise<DayOverrides> {
  let q = db
    .from("batch_sessions")
    .select("batch_id, start_time, end_time, kind, moved_from")
    .eq("session_date", date)
    .not("start_time", "is", null);
  if (batchIds) {
    if (batchIds.length === 0) return new Map();
    q = q.in("batch_id", batchIds);
  }
  const { data, error } = await q;
  if (error || !data) return new Map();
  return new Map(
    (data as ({ batch_id: string } & ClassOverride)[]).map((r) => [
      r.batch_id,
      { start_time: r.start_time, end_time: r.end_time, kind: r.kind === "extra" ? "extra" : "moved", moved_from: r.moved_from },
    ]),
  );
}

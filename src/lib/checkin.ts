import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatDate, formatTime, nowIST, toMinutes } from "@/lib/time";
import { batchesOnDay, type Schedule } from "@/lib/schedule";
import { loadOverrides } from "@/lib/class-overrides";

/** Check-in opens this many minutes before a batch starts and stays open until it ends. */
export const OPENS_BEFORE_MIN = 15;

/** A batch as it runs today: start/end come from today's timing in its schedule. */
type Batch = {
  id: string;
  name: string;
  schedule: Schedule;
  start_time: string;
  end_time: string;
  late_after_min: number;
  /** Drop-in (doubts / test) batch: never late, never auto-absent, not in the attendance %. */
  drop_in?: boolean;
};

/** Is a batch (with today's times) open for check-in at `minutes` past midnight? */
export function isOpenAt(b: { start_time: string; end_time: string }, minutes: number) {
  return minutes >= toMinutes(b.start_time) - OPENS_BEFORE_MIN && minutes <= toMinutes(b.end_time);
}

/**
 * A guest is a student checking in to another batch's class as an additional class.
 * approved = a teacher added them first; pending = not added, so a teacher or admin must approve it.
 */
export type GuestStatus = "approved" | "pending";

export type CheckinOutcome =
  | {
      ok: true;
      status: "present" | "late";
      batchName: string;
      checkedInAt: string;
      alreadyMarked: boolean;
      /** null = the student's own batch. */
      guest: GuestStatus | "rejected" | null;
    }
  | { ok: false; error: string };

type CurrentBatch = { batch: Batch; date: string; minutes: number; guest: GuestStatus | null };

/**
 * The batch this student can check in to right now (window: start − 15 min … end), or an explanation.
 * With `batchId` (from a batch-specific QR), only that batch is accepted. If it isn't one of the student's
 * batches but is open, they check in as a guest: "approved" if a teacher added them for today, else "pending".
 * Without `batchId`, if two of the student's batches overlap, the one starting soonest wins.
 */
export async function findCurrentBatch(
  db: SupabaseClient,
  studentId: string,
  now = new Date(),
  batchId: string | null = null,
): Promise<CurrentBatch | { error: string }> {
  const { date, weekday, minutes } = nowIST(now);
  const [{ data }, overrides] = await Promise.all([
    db
      .from("student_batches")
      .select("batches!inner(id, name, schedule, late_after_min, active, drop_in)")
      .eq("student_id", studentId)
      .eq("batches.active", true),
    // Rescheduled / extra classes today replace the weekly timing.
    loadOverrides(db, date),
  ]);

  const todays: Batch[] = batchesOnDay(
    ((data ?? []) as unknown as { batches: Omit<Batch, "start_time" | "end_time"> }[]).map((r) => r.batches),
    weekday,
    overrides,
  );

  const open = todays.filter((b) => isOpenAt(b, minutes));

  if (batchId) {
    const chosen = open.find((b) => b.id === batchId);
    if (chosen) return { batch: chosen, date, minutes, guest: null };
    if (todays.some((b) => b.id === batchId)) {
      const mine = todays.find((b) => b.id === batchId)!;
      return { error: `Check-in for ${mine.name} isn't open right now.` };
    }
    if ((data ?? []).some((r) => (r as unknown as { batches: { id: string } }).batches.id === batchId)) {
      return { error: "That batch has no class today." };
    }

    // Not one of the student's batches: a guest, if that batch's class is open now.
    const { data: host } = await db
      .from("batches")
      .select("id, name, schedule, late_after_min, active, drop_in")
      .eq("id", batchId)
      .eq("active", true)
      .maybeSingle();
    const hostToday = host ? batchesOnDay([host as Omit<Batch, "start_time" | "end_time">], weekday, overrides)[0] : undefined;
    if (!hostToday || !isOpenAt(hostToday, minutes)) {
      return { error: `Check-in for ${host?.name ?? "that batch"} isn't open right now.` };
    }
    const { data: invited } = await db
      .from("batch_guests")
      .select("id")
      .eq("batch_id", batchId)
      .eq("student_id", studentId)
      .eq("session_date", date)
      .maybeSingle();
    return { batch: hostToday, date, minutes, guest: invited ? "approved" : "pending" };
  }

  if (todays.length === 0) return { error: "You have no batch today." };
  if (open.length > 0) {
    // A regular class beats a drop-in (doubts / test) batch that is open all day.
    open.sort(
      (a, b) =>
        Number(!!a.drop_in) - Number(!!b.drop_in) ||
        Math.abs(toMinutes(a.start_time) - minutes) - Math.abs(toMinutes(b.start_time) - minutes),
    );
    return { batch: open[0], date, minutes, guest: null };
  }

  const next = todays.find((b) => toMinutes(b.start_time) - OPENS_BEFORE_MIN > minutes);
  if (next) {
    const opensAt = toMinutes(next.start_time) - OPENS_BEFORE_MIN;
    const hh = String(Math.floor(opensAt / 60)).padStart(2, "0");
    const mm = String(opensAt % 60).padStart(2, "0");
    return {
      error: `Check-in for ${next.name} (${formatTime(next.start_time)}) opens at ${formatTime(`${hh}:${mm}`)}.`,
    };
  }
  return { error: "Today's batches are over." };
}

/** Finds or creates a batch's session row for a date without overwriting a cancellation. */
export async function getSession(db: SupabaseClient, batchId: string, date: string) {
  await db
    .from("batch_sessions")
    .upsert({ batch_id: batchId, session_date: date }, { onConflict: "batch_id,session_date", ignoreDuplicates: true });
  const { data, error } = await db
    .from("batch_sessions")
    .select("id, status, note")
    .eq("batch_id", batchId)
    .eq("session_date", date)
    .single();
  if (error) throw new Error(error.message);
  return data as { id: string; status: "scheduled" | "cancelled" | "holiday"; note: string | null };
}

/**
 * Records a check-in for the student's current batch. Shared by phone check-in (Phase 2),
 * kiosk check-in (Phase 4). The caller must already have verified identity, QR and location.
 */
export async function recordCheckin(
  db: SupabaseClient,
  input: {
    studentId: string;
    method: "phone" | "kiosk" | "teacher";
    gpsDistanceM?: number | null;
    faceScore?: number | null;
    selfiePath?: string | null;
    faceMeta?: Record<string, unknown> | null;
    markedBy?: string | null;
    /** From a batch-specific QR: check in to this batch only. */
    batchId?: string | null;
  },
  now = new Date(),
): Promise<CheckinOutcome> {
  const current = await findCurrentBatch(db, input.studentId, now, input.batchId ?? null);
  if ("error" in current) return { ok: false, error: current.error };
  const { batch, date, minutes, guest } = current;

  const session = await getSession(db, batch.id, date);
  if (session.status !== "scheduled") {
    const what = session.status === "holiday" ? "a holiday" : "cancelled";
    return { ok: false, error: `${batch.name} is ${what} today${session.note ? ` (${session.note})` : ""}.` };
  }

  const status: "present" | "late" =
    !batch.drop_in && minutes > toMinutes(batch.start_time) + batch.late_after_min ? "late" : "present";
  const checkedInAt = now.toISOString();
  const row = {
    status,
    method: input.method,
    checked_in_at: checkedInAt,
    gps_distance_m: input.gpsDistanceM ?? null,
    face_score: input.faceScore ?? null,
    selfie_path: input.selfiePath ?? null,
    face_meta: input.faceMeta ?? null,
    marked_by: input.markedBy ?? null,
    guest_status: guest,
  };

  const { data: existing } = await db
    .from("attendance")
    .select("id, status, method, checked_in_at, guest_status")
    .eq("session_id", session.id)
    .eq("student_id", input.studentId)
    .maybeSingle();

  if (existing) {
    // Marked absent automatically, then arrived: upgrade to late. (The absent alert may already have gone.)
    if (existing.status === "absent" && existing.method === "system") {
      const { error } = await db.from("attendance").update({ ...row, status: "late" }).eq("id", existing.id);
      if (error) return { ok: false, error: "Could not save attendance. Try again." };
      return { ok: true, status: "late", batchName: batch.name, checkedInAt, alreadyMarked: false, guest };
    }
    return {
      ok: true,
      status: existing.status === "late" ? "late" : "present",
      batchName: batch.name,
      checkedInAt: existing.checked_in_at ?? checkedInAt,
      alreadyMarked: true,
      guest: (existing.guest_status as GuestStatus | "rejected" | null) ?? null,
    };
  }

  const { error } = await db.from("attendance").insert({ ...row, session_id: session.id, student_id: input.studentId });
  if (error) {
    // Two scans at the same moment: the unique constraint keeps one; report it as already marked.
    if (error.code === "23505") {
      return { ok: true, status, batchName: batch.name, checkedInAt, alreadyMarked: true, guest };
    }
    return { ok: false, error: "Could not save attendance. Try again." };
  }
  return { ok: true, status, batchName: batch.name, checkedInAt, alreadyMarked: false, guest };
}

/**
 * Teacher override: set (or clear, with status null) one student's attendance for a batch on a date.
 * Keeps the original check-in time when changing an existing record. Always logged with the teacher's id.
 */
export async function markManually(
  db: SupabaseClient,
  input: {
    batchId: string;
    date: string;
    studentId: string;
    status: "present" | "late" | "absent" | null;
    staffId: string;
    note?: string | null;
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await getSession(db, input.batchId, input.date);
  if (session.status !== "scheduled") {
    return { ok: false, error: `This class is marked as ${session.status} on ${formatDate(input.date)}. Restore it first.` };
  }

  if (input.status === null) {
    const { error } = await db.from("attendance").delete().eq("session_id", session.id).eq("student_id", input.studentId);
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  const { data: existing } = await db
    .from("attendance")
    .select("id, status, checked_in_at")
    .eq("session_id", session.id)
    .eq("student_id", input.studentId)
    .maybeSingle();

  // Same status, only the reason changes (e.g. a reason for a student who checked in by phone):
  // keep how they checked in, just save the reason.
  if (existing && existing.status === input.status) {
    const { error } = await db
      .from("attendance")
      .update({ note: input.note ?? null, marked_by: input.staffId }) // marked_by = who wrote the reason
      .eq("id", existing.id);
    return error ? { ok: false, error: error.message } : { ok: true };
  }

  const row = {
    status: input.status,
    method: "teacher" as const,
    marked_by: input.staffId,
    note: input.note ?? null,
    checked_in_at:
      input.status === "absent" ? null : (existing?.checked_in_at ?? new Date().toISOString()),
  };
  const { error } = existing
    ? await db.from("attendance").update(row).eq("id", existing.id)
    : await db.from("attendance").insert({ ...row, session_id: session.id, student_id: input.studentId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

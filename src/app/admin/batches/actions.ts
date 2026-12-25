"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ruleFor, scheduleError, type Schedule } from "@/lib/schedule";
import { queueClassCancelled, whatsappBlocked } from "@/lib/notifications";
import { formatDate, formatTime, nowIST, todayIST, toMinutes, weekdayOf } from "@/lib/time";
import type { ActionState } from "@/components/ui";

const time = z.string().regex(/^\d{2}:\d{2}$/, "Enter start and end times");

const RuleSchema = z.object({
  days: z.array(z.number().int().min(0).max(6)),
  start_time: time,
  end_time: time,
});

const BatchSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(80),
    subject: z.string().trim().max(80).optional(),
    schedule: z.array(RuleSchema).min(1, "Add at least one timing").max(7),
    late_after_min: z.coerce.number().int().min(0).max(120),
    absent_after_min: z.coerce.number().int().min(1).max(180),
    drop_in: z.boolean(),
    // Only sent once centres are set up (migration 0010).
    centre_id: z.string().uuid("Choose the centre").optional(),
  })
  .superRefine((b, ctx) => {
    const err = scheduleError(b.schedule);
    if (err) ctx.addIssue({ code: z.ZodIssueCode.custom, message: err });
  })
  .refine((b) => b.absent_after_min >= b.late_after_min, {
    message: "Absent cutoff must be the same as or later than the late cutoff",
  });

function parseBatch(formData: FormData) {
  let schedule: unknown = [];
  try {
    schedule = JSON.parse(String(formData.get("schedule") ?? "[]"));
  } catch {
    // reported by the schema below
  }
  const parsed = BatchSchema.safeParse({
    name: formData.get("name"),
    subject: formData.get("subject") || undefined,
    schedule,
    late_after_min: formData.get("late_after_min"),
    absent_after_min: formData.get("absent_after_min"),
    drop_in: formData.get("drop_in") === "on",
    centre_id: formData.has("centre_id") ? String(formData.get("centre_id") ?? "") : undefined,
  });
  if (parsed.success) {
    // Store each rule's days in order, rules in weekday order of their first day.
    parsed.data.schedule = parsed.data.schedule
      .map((r) => ({ ...r, days: [...r.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) }))
      .sort((a, b) => ((a.days[0] + 6) % 7) - ((b.days[0] + 6) % 7));
  }
  return parsed;
}

function dbError(message: string): ActionState {
  if (message.includes("duplicate key")) return { error: "A batch with that name already exists." };
  return { error: message };
}

export async function createBatch(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = parseBatch(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { data, error } = await supabase.from("batches").insert(parsed.data).select("id").single();
  if (error) return dbError(error.message);
  revalidatePath("/admin/batches");
  redirect(`/admin/batches/${data.id}`);
}

export async function updateBatch(id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = parseBatch(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { error } = await supabase.from("batches").update(parsed.data).eq("id", id);
  if (error) return dbError(error.message);
  revalidatePath("/admin/batches");
  revalidatePath(`/admin/batches/${id}`);
  return { ok: "Saved." };
}

export async function setBatchActive(id: string, active: boolean) {
  const { supabase } = await requireAdmin();
  await supabase.from("batches").update({ active }).eq("id", id);
  revalidatePath("/admin/batches");
  revalidatePath(`/admin/batches/${id}`);
}

const MergeSchema = z.object({
  source_id: z.string().uuid("Pick the batch to merge in"),
  new_name: z.string().trim().max(80).optional(),
});

/**
 * Merges another batch into this one (e.g. "XII Accounts B1 (Sun)" into "XII Accounts B1 (Wed/Fri)"):
 * timings, students and past classes move over, the other batch is deleted. Optionally renames.
 */
export async function mergeBatch(targetId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = MergeSchema.safeParse({
    source_id: formData.get("source_id"),
    new_name: formData.get("new_name") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { error } = await createAdminClient().rpc("merge_batches", {
    target_id: targetId,
    source_id: parsed.data.source_id,
    new_name: parsed.data.new_name ?? null,
  });
  if (error) return dbError(error.message);
  revalidatePath("/admin/batches");
  revalidatePath(`/admin/batches/${targetId}`);
  revalidatePath("/admin");
  return { ok: "Merged. The other batch's timings, students and past attendance are now part of this batch." };
}

const SessionSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  status: z.enum(["cancelled", "holiday", "scheduled"]),
  note: z.string().trim().max(200).optional(),
});

/**
 * Cancel a class, mark a holiday, or restore it. batchId = "all" applies to every active batch.
 * A cancelled/holiday session never produces absent marks or WhatsApp alerts.
 */
export async function setSessionStatus(batchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase, staff } = await requireAdmin();
  const parsed = SessionSchema.safeParse({
    date: formData.get("date"),
    status: formData.get("status"),
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { date, status, note } = parsed.data;

  let batchIds = [batchId];
  if (batchId === "all") {
    const { data } = await supabase.from("batches").select("id").eq("active", true);
    batchIds = (data ?? []).map((b) => b.id);
    if (batchIds.length === 0) return { error: "No active batches." };
  }

  if (batchId !== "all" && status === "scheduled") {
    // Restoring the original date of a moved class would leave the class on two days.
    const { data: moved } = await supabase
      .from("batch_sessions")
      .select("moved_to")
      .eq("batch_id", batchId)
      .eq("session_date", date)
      .maybeSingle();
    const movedTo = (moved as { moved_to?: string | null } | null)?.moved_to;
    if (movedTo) {
      return { error: `This class was moved to ${formatDate(movedTo)}. Use “Undo” under Reschedule or add a class instead.` };
    }
  }

  const rows = batchIds.map((id) => ({ batch_id: id, session_date: date, status, note: note ?? null }));
  const { error } = await supabase.from("batch_sessions").upsert(rows, { onConflict: "batch_id,session_date" });
  if (error) return { error: error.message };

  revalidatePath("/admin");
  revalidatePath("/admin/batches");
  if (batchId !== "all") revalidatePath(`/admin/batches/${batchId}`);
  const label = status === "scheduled" ? "restored" : status === "holiday" ? "marked as holiday" : "cancelled";
  let notice = "";
  if (status !== "scheduled" && formData.get("notify") && date >= todayIST()) {
    const db = createAdminClient();
    const blocked = await whatsappBlocked(db);
    if (blocked) notice = ` ${blocked}`;
    else {
      const n = await queueClassCancelled(db, batchIds, date, status, note ?? null, staff.id, batchId === "all");
      notice = n ? ` WhatsApp sent to ${n} parent${n === 1 ? "" : "s"} over the next few minutes.` : " Parents had already been told.";
    }
  }
  return { ok: `${formatDate(date)} ${label}${batchId === "all" ? " for all batches" : ""}.${notice}` };
}

/**
 * Sets which teachers teach a batch (replaces the current list). Teachers see and mark only their batches.
 * Errors are rare (bad ids); the page simply reloads with the saved list.
 */
export async function setBatchTeachers(batchId: string, formData: FormData) {
  await requireAdmin();
  const ids = z.array(z.string().uuid()).safeParse(formData.getAll("teacher_id"));
  if (!z.string().uuid().safeParse(batchId).success || !ids.success) return;
  const db = createAdminClient();
  // Teachers and admins can be assigned (an admin who teaches a batch); never kiosk accounts.
  const { data: teachers } = ids.data.length
    ? await db.from("staff").select("id").in("id", ids.data).in("role", ["teacher", "admin", "director", "boss"])
    : { data: [] as { id: string }[] };
  const keep = (teachers ?? []).map((t) => t.id);

  let del = db.from("batch_teachers").delete().eq("batch_id", batchId);
  if (keep.length) del = del.not("staff_id", "in", `(${keep.join(",")})`);
  await del;
  if (keep.length) {
    await db
      .from("batch_teachers")
      .upsert(keep.map((staff_id) => ({ batch_id: batchId, staff_id })), { onConflict: "batch_id,staff_id", ignoreDuplicates: true });
  }
  revalidatePath("/admin/batches");
  revalidatePath(`/admin/batches/${batchId}`);
}

// ---------- Reschedule a class / extra class ----------

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optTime = z.union([z.literal(""), time]).optional();

type SessionRow = {
  id: string;
  session_date: string;
  status: "scheduled" | "cancelled" | "holiday";
  note: string | null;
  start_time: string | null;
  end_time: string | null;
  kind: "regular" | "moved" | "extra";
  moved_from: string | null;
  moved_to: string | null;
};
const SESSION_COLS = "id, session_date, status, note, start_time, end_time, kind, moved_from, moved_to";

const hhmm = (t: string) => t.slice(0, 5);

/** The batch and its session rows on the given dates (keyed by date). Errors if migration 0019 hasn't run. */
async function loadBatchDays(batchId: string, dates: string[]) {
  const db = createAdminClient();
  const [{ data: batch }, sessions] = await Promise.all([
    db.from("batches").select("id, name, schedule, active").eq("id", batchId).maybeSingle(),
    db.from("batch_sessions").select(SESSION_COLS).eq("batch_id", batchId).in("session_date", dates),
  ]);
  if (sessions.error) {
    return { error: "Run migration 0019_class_changes.sql in Supabase first (it adds rescheduling and extra classes)." } as const;
  }
  if (!batch) return { error: "Batch not found." } as const;
  const byDate = new Map(((sessions.data ?? []) as SessionRow[]).map((r) => [r.session_date, r]));
  return { db, batch: batch as { id: string; name: string; schedule: Schedule; active: boolean }, byDate } as const;
}

async function hasAttendance(db: ReturnType<typeof createAdminClient>, sessionId: string | undefined) {
  if (!sessionId) return false;
  const { count } = await db.from("attendance").select("id", { count: "exact", head: true }).eq("session_id", sessionId);
  return (count ?? 0) > 0;
}

/** Why a batch can't take a new class on `date`, or null if the day is free. One class per batch per day. */
function dayTaken(schedule: Schedule, date: string, row: SessionRow | undefined): string | null {
  const day = formatDate(date);
  if (row?.status === "holiday") return `${day} is marked as a holiday for this batch. Restore it first.`;
  if (row?.start_time && row.status === "scheduled") return `This batch already has a class on ${day} (${formatTime(row.start_time)}).`;
  if (row?.start_time) return `This batch has a cancelled class on ${day}. Restore it instead, or pick another date.`;
  if (row?.moved_to) return `This batch's class on ${day} was moved to ${formatDate(row.moved_to)}. Undo that first, or pick another date.`;
  const rule = ruleFor(schedule, weekdayOf(date));
  if (rule) {
    return row?.status === "cancelled"
      ? `${day} has a cancelled class for this batch. Restore it, or reschedule it to a new time.`
      : `This batch already has a class on ${day} (${formatTime(rule.start_time)}). To change its time, use Reschedule.`;
  }
  return null;
}

function revalidateClassPages(batchId: string) {
  revalidatePath("/admin");
  revalidatePath("/admin/today");
  revalidatePath(`/admin/batches/${batchId}`);
}

const RescheduleSchema = z.object({
  from_date: isoDate,
  to_date: isoDate,
  start_time: optTime,
  end_time: optTime,
  note: z.string().trim().max(200).optional(),
});

/**
 * Moves one class of a batch to another date and/or time. The original date is marked cancelled
 * (with "Moved to …"), so it takes no attendance and sends no absent alerts; the class then runs on the
 * new date at the new time: check-in, kiosk, auto-absent and alerts all follow the new timing.
 * Leave the times blank to keep the class's usual timing.
 */
export async function rescheduleClass(batchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { staff } = await requireAdmin();
  const parsed = RescheduleSchema.safeParse({
    from_date: formData.get("from_date"),
    to_date: formData.get("to_date"),
    start_time: formData.get("start_time") ?? "",
    end_time: formData.get("end_time") ?? "",
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { from_date, to_date, note } = parsed.data;
  const today = todayIST();
  if (from_date < today) return { error: "That class has already happened. Pick today or a later class." };
  if (to_date < today) return { error: "The new date can't be in the past." };

  const loaded = await loadBatchDays(batchId, [from_date, to_date]);
  if ("error" in loaded) return { error: loaded.error };
  const { db, batch, byDate } = loaded;
  if (!batch.active) return { error: "This batch is inactive." };

  // The class being moved: a regular class on that weekday, or a class already moved / added to that date.
  const from = byDate.get(from_date);
  const fromRule = from?.start_time
    ? { start_time: from.start_time, end_time: from.end_time! }
    : ruleFor(batch.schedule, weekdayOf(from_date));
  if (!fromRule) return { error: `${batch.name} has no class on ${formatDate(from_date)}.` };
  if (from?.moved_to) return { error: `That class was already moved to ${formatDate(from.moved_to)}. Undo that first.` };
  if (from && from.status !== "scheduled") {
    return { error: `The class on ${formatDate(from_date)} is marked as ${from.status}. Restore it first.` };
  }
  if (await hasAttendance(db, from?.id)) {
    return { error: `Attendance has already been taken for ${formatDate(from_date)}, so that class can't be moved.` };
  }

  const start = parsed.data.start_time || hhmm(fromRule.start_time);
  const end = parsed.data.end_time || hhmm(fromRule.end_time);
  if (end <= start) return { error: "End time must be after start time." };
  if (to_date === today && toMinutes(end) <= nowIST().minutes) return { error: "That time has already passed today." };

  // A class moved twice keeps pointing at the date it was first on.
  const origin = from?.kind === "moved" && from.moved_from ? from.moved_from : from_date;
  const kind = from?.kind === "extra" ? "extra" : "moved";
  const when = `${formatDate(to_date)}, ${formatTime(start)}–${formatTime(end)}`;

  if (to_date === from_date) {
    // Same day, new time.
    if (hhmm(fromRule.start_time) === start && hhmm(fromRule.end_time) === end) return { error: "That is already the class's timing." };
    const { error } = await db.from("batch_sessions").upsert(
      {
        batch_id: batchId,
        session_date: from_date,
        status: "scheduled",
        start_time: start,
        end_time: end,
        kind,
        moved_from: kind === "moved" ? origin : null,
        note: note ?? from?.note ?? null,
        changed_by: staff.id,
      },
      { onConflict: "batch_id,session_date" },
    );
    if (error) return { error: error.message };
    revalidateClassPages(batchId);
    return { ok: `${batch.name}: class on ${formatDate(from_date)} now runs ${formatTime(start)}–${formatTime(end)}.` };
  }

  const to = byDate.get(to_date);
  const taken = dayTaken(batch.schedule, to_date, to);
  if (taken) return { error: taken };
  if (await hasAttendance(db, to?.id)) return { error: `Attendance is already recorded for this batch on ${formatDate(to_date)}.` };

  const { error: e1 } = await db.from("batch_sessions").upsert(
    {
      batch_id: batchId,
      session_date: to_date,
      status: "scheduled",
      start_time: start,
      end_time: end,
      kind,
      moved_from: kind === "moved" ? origin : null,
      moved_to: null,
      note: note ?? null,
      alerts_sent_at: null,
      changed_by: staff.id,
    },
    { onConflict: "batch_id,session_date" },
  );
  if (e1) return { error: e1.message };

  // The old date: if it is the class's own date it is marked moved (cancelled, "Moved to …");
  // if the class had only been added or moved there (extra class, or moved before), that row just goes away.
  const fromIsOrigin = !from?.start_time || from.moved_from === from_date;
  const { error: e2 } = !fromIsOrigin
      ? await db.from("batch_sessions").delete().eq("id", from!.id)
      : await db.from("batch_sessions").upsert(
          {
            batch_id: batchId,
            session_date: from_date,
            status: "cancelled",
            start_time: null,
            end_time: null,
            kind: "regular",
            moved_from: null,
            moved_to: to_date,
            note: `Moved to ${when}${note ? ` – ${note}` : ""}`,
            changed_by: staff.id,
          },
          { onConflict: "batch_id,session_date" },
        );
  if (e2) return { error: e2.message };

  // Moving an already-moved class again: keep the original date pointing at the latest date.
  if (origin !== from_date) {
    await db
      .from("batch_sessions")
      .update({ moved_to: to_date, note: `Moved to ${when}${note ? ` – ${note}` : ""}` })
      .eq("batch_id", batchId)
      .eq("session_date", origin);
  }

  revalidateClassPages(batchId);
  return { ok: `${batch.name}: class of ${formatDate(from_date)} moved to ${when}.` };
}

const ExtraSchema = z.object({
  date: isoDate,
  start_time: time,
  end_time: time,
  note: z.string().trim().max(200).optional(),
});

/**
 * Schedules an extra class for a batch on a date it doesn't normally meet. It behaves like any class of the
 * batch: students check in, absentees are marked and alerted, and it counts in the attendance %.
 */
export async function addExtraClass(batchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { staff } = await requireAdmin();
  const parsed = ExtraSchema.safeParse({
    date: formData.get("date"),
    start_time: formData.get("start_time"),
    end_time: formData.get("end_time"),
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { date, start_time, end_time, note } = parsed.data;
  if (end_time <= start_time) return { error: "End time must be after start time." };
  if (date < todayIST()) return { error: "The date can't be in the past." };
  if (date === todayIST() && toMinutes(end_time) <= nowIST().minutes) return { error: "That time has already passed today." };

  const loaded = await loadBatchDays(batchId, [date]);
  if ("error" in loaded) return { error: loaded.error };
  const { db, batch, byDate } = loaded;
  if (!batch.active) return { error: "This batch is inactive." };
  const row = byDate.get(date);
  const taken = dayTaken(batch.schedule, date, row);
  if (taken) return { error: taken };
  if (await hasAttendance(db, row?.id)) return { error: `Attendance is already recorded for this batch on ${formatDate(date)}.` };

  const { error } = await db.from("batch_sessions").upsert(
    {
      batch_id: batchId,
      session_date: date,
      status: "scheduled",
      start_time,
      end_time,
      kind: "extra",
      moved_from: null,
      moved_to: null,
      note: note ?? null,
      alerts_sent_at: null,
      changed_by: staff.id,
    },
    { onConflict: "batch_id,session_date" },
  );
  if (error) return { error: error.message };
  revalidateClassPages(batchId);
  return { ok: `Extra class for ${batch.name} on ${formatDate(date)}, ${formatTime(start_time)}–${formatTime(end_time)}.` };
}

/**
 * Undoes a reschedule (the class goes back to its original date and time) or removes an extra class.
 * Refused once attendance has been taken for the new class.
 */
export async function undoClassChange(batchId: string, sessionDate: string, _prev: ActionState): Promise<ActionState> {
  await requireAdmin();
  if (!isoDate.safeParse(sessionDate).success) return { error: "Bad date." };
  const loaded = await loadBatchDays(batchId, [sessionDate]);
  if ("error" in loaded) return { error: loaded.error };
  const { db, batch, byDate } = loaded;
  const row = byDate.get(sessionDate);
  if (!row?.start_time) return { error: "Nothing to undo for that date." };
  if (await hasAttendance(db, row.id)) {
    return { error: `Attendance has already been taken for ${formatDate(sessionDate)}. Cancel the class instead if it didn't happen.` };
  }

  const { error } = await db.from("batch_sessions").delete().eq("id", row.id);
  if (error) return { error: error.message };

  if (row.kind === "moved" && row.moved_from && row.moved_from !== sessionDate) {
    // Bring the class back on its original date (only if that date still points here).
    await db
      .from("batch_sessions")
      .update({ status: "scheduled", moved_to: null, note: null })
      .eq("batch_id", batchId)
      .eq("session_date", row.moved_from)
      .eq("moved_to", sessionDate);
  }
  revalidateClassPages(batchId);
  const what =
    row.kind === "extra"
      ? `Extra class on ${formatDate(sessionDate)} removed.`
      : row.moved_from && row.moved_from !== sessionDate
        ? `Class is back on ${formatDate(row.moved_from)} at its usual time.`
        : `Class on ${formatDate(sessionDate)} is back at its usual time.`;
  return { ok: `${batch.name}: ${what}` };
}

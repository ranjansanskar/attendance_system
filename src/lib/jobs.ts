import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSession } from "@/lib/checkin";
import { formatTime, nowIST, toMinutes, weekdayOf } from "@/lib/time";
import { ruleFor, timingFor, type Schedule } from "@/lib/schedule";
import { loadOverrides } from "@/lib/class-overrides";
import { sendAbsentTemplate } from "@/lib/whatsapp";
import { sendNotifications } from "@/lib/notifications";
import { runFeeJob } from "@/lib/fees";

const MAX_ATTEMPTS = 3;
/** Don't send an absent alert more than this long after it was created (e.g. if sending was down all day). */
const MAX_ALERT_AGE_MS = 12 * 60 * 60_000;
const SELFIE_KEEP_DAYS = 30;

type Settings = {
  institute_name: string;
  contact_phone: string | null;
  whatsapp_enabled: boolean;
  cleanup_last_run: string | null;
};

async function settings(db: SupabaseClient): Promise<Settings> {
  const { data } = await db
    .from("app_settings")
    .select("institute_name, contact_phone, whatsapp_enabled, cleanup_last_run")
    .eq("id", 1)
    .single();
  return data as Settings;
}

/**
 * Once a batch's absent cutoff (start + absent_after_min) has passed today, every active student of
 * the batch with no attendance record is marked absent (method "system"). Runs once per class.
 */
export async function markAbsentees(db: SupabaseClient, now = new Date()) {
  const { date, weekday, minutes } = nowIST(now);
  const { data: batches } = await db
    .from("batches")
    .select("id, schedule, absent_after_min")
    .eq("active", true)
    .eq("drop_in", false); // drop-in (doubts / test) batches: nobody is expected, so nobody is marked absent

  // Rescheduled / extra classes today use their own timing instead of the weekly one.
  const overrides = await loadOverrides(db, date);

  let marked = 0;
  for (const b of batches ?? []) {
    // Today's timing for this batch (batches can meet at different times on different days).
    const rule = timingFor({ id: b.id, schedule: b.schedule as Schedule }, weekday, overrides);
    if (!rule) continue;
    if (minutes < toMinutes(rule.start_time) + b.absent_after_min) continue;

    const session = await getSession(db, b.id, date);
    if (session.status !== "scheduled") continue;

    // Claim the class so overlapping runs don't both process it.
    const { data: claimed } = await db
      .from("batch_sessions")
      .update({ alerts_sent_at: now.toISOString() })
      .eq("id", session.id)
      .is("alerts_sent_at", null)
      .select("id");
    if (!claimed?.length) continue;

    const [{ data: members }, { data: existing }] = await Promise.all([
      db.from("student_batches").select("student_id, students!inner(active)").eq("batch_id", b.id).eq("students.active", true),
      db.from("attendance").select("student_id").eq("session_id", session.id),
    ]);
    const have = new Set((existing ?? []).map((r) => r.student_id));
    const missing = (members ?? []).map((m) => m.student_id).filter((id) => !have.has(id));
    if (missing.length) {
      await db.from("attendance").upsert(
        missing.map((student_id) => ({ session_id: session.id, student_id, status: "absent", method: "system" })),
        { onConflict: "session_id,student_id", ignoreDuplicates: true },
      );
      marked += missing.length;
    }
  }
  return marked;
}

/**
 * Creates one alert per absent record of today's processed classes (auto-marked or marked absent by a
 * teacher). Alerts are created as "skipped" (kept for the record, never sent) when WhatsApp alerts are
 * turned off. (Parents' consent is collected offline at the office.)
 */
export async function queueAlerts(db: SupabaseClient, now = new Date()) {
  const { date } = nowIST(now);
  const s = await settings(db);
  const { data: absents } = await db
    .from("attendance")
    .select("id, student_id, students(parent_phone), batch_sessions!inner(session_date, alerts_sent_at)")
    .eq("status", "absent")
    .eq("batch_sessions.session_date", date)
    .not("batch_sessions.alerts_sent_at", "is", null);
  if (!absents?.length) return 0;

  const { data: existing } = await db
    .from("alerts")
    .select("attendance_id")
    .in(
      "attendance_id",
      absents.map((a) => a.id),
    );
  const done = new Set((existing ?? []).map((e) => e.attendance_id));

  type Absent = { id: string; student_id: string; students: { parent_phone: string } };
  const rows = (absents as unknown as Absent[])
    .filter((a) => !done.has(a.id))
    .map((a) => {
      const skip = !s.whatsapp_enabled ? "WhatsApp alerts are turned off" : null;
      return {
        attendance_id: a.id,
        student_id: a.student_id,
        to_phone: a.students.parent_phone,
        status: skip ? "skipped" : "queued",
        error: skip,
      };
    });
  if (rows.length) await db.from("alerts").upsert(rows, { onConflict: "attendance_id", ignoreDuplicates: true });
  return rows.filter((r) => r.status === "queued").length;
}

/** Sends queued alerts (and retries failed ones up to 3 times). Rechecks that the student is still absent. */
export async function sendAlerts(db: SupabaseClient, now = new Date()) {
  const s = await settings(db);
  const result = { sent: 0, failed: 0, skipped: 0 };
  if (!s.whatsapp_enabled) return result;

  // Give up on anything too old, and on sends interrupted mid-way (crash/timeout) more than 10 minutes ago.
  const tooOld = new Date(now.getTime() - MAX_ALERT_AGE_MS).toISOString();
  await db
    .from("alerts")
    .update({ status: "skipped", error: "Too old to send" })
    .in("status", ["queued", "failed"])
    .lt("created_at", tooOld);
  await db
    .from("alerts")
    .update({ status: "failed", error: "Send interrupted" })
    .eq("status", "sending")
    .lt("created_at", new Date(now.getTime() - 10 * 60_000).toISOString());

  const { data: pending } = await db
    .from("alerts")
    .select("id, attempts, status, to_phone, attendance_id")
    .in("status", ["queued", "failed"])
    .lt("attempts", MAX_ATTEMPTS)
    .order("created_at")
    .limit(60);

  for (const a of pending ?? []) {
    // Claim it (only one run may send it).
    const { data: claimed } = await db
      .from("alerts")
      .update({ status: "sending", attempts: a.attempts + 1 })
      .eq("id", a.id)
      .eq("status", a.status)
      .eq("attempts", a.attempts)
      .select("id");
    if (!claimed?.length) continue;

    const { data: att } = await db
      .from("attendance")
      .select("status, students(name), batch_sessions(*, batches(name, schedule))")
      .eq("id", a.attendance_id)
      .single();
    const rec = att as unknown as {
      status: string;
      students: { name: string };
      // "*" so this still works before migration 0019 adds start_time (a rescheduled / extra class's own time).
      batch_sessions: { session_date: string; start_time?: string | null; batches: { name: string; schedule: Schedule } };
    } | null;

    if (!rec || rec.status !== "absent") {
      await db
        .from("alerts")
        .update({ status: "skipped", error: rec ? `No longer absent (now ${rec.status})` : "Attendance record removed" })
        .eq("id", a.id);
      result.skipped++;
      continue;
    }

    const d = new Date(`${rec.batch_sessions.session_date}T12:00:00Z`);
    const dayRule = rec.batch_sessions.start_time
      ? { start_time: rec.batch_sessions.start_time }
      : ruleFor(rec.batch_sessions.batches.schedule, weekdayOf(rec.batch_sessions.session_date));
    const res = await sendAbsentTemplate(a.to_phone, {
      institute: s.institute_name,
      student: rec.students.name,
      batch: dayRule
        ? `${rec.batch_sessions.batches.name} (${formatTime(dayRule.start_time)})`
        : rec.batch_sessions.batches.name,
      date: d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }),
      contact: s.contact_phone || s.institute_name,
    });

    if (res.ok) {
      await db
        .from("alerts")
        .update({ status: "sent", wa_message_id: res.messageId, error: null, sent_at: new Date().toISOString() })
        .eq("id", a.id);
      result.sent++;
    } else {
      await db
        .from("alerts")
        .update({ status: "failed", error: res.error, ...(res.permanent ? { attempts: MAX_ATTEMPTS } : {}) })
        .eq("id", a.id);
      result.failed++;
    }
  }
  return result;
}

/** Once a day: delete check-in selfies older than 30 days (storage folders are named by date). */
export async function cleanupSelfies(db: SupabaseClient, now = new Date()) {
  const { date } = nowIST(now);
  const s = await settings(db);
  if (s.cleanup_last_run === date) return 0;

  const cutoff = new Date(Date.parse(date) - SELFIE_KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  const bucket = db.storage.from("selfies");
  const { data: days } = await bucket.list("", { limit: 1000 });
  let removed = 0;

  for (const day of days ?? []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day.name) || day.name >= cutoff) continue;
    const { data: studentDirs } = await bucket.list(day.name, { limit: 1000 });
    const paths: string[] = [];
    for (const dir of studentDirs ?? []) {
      const { data: files } = await bucket.list(`${day.name}/${dir.name}`, { limit: 1000 });
      for (const f of files ?? []) paths.push(`${day.name}/${dir.name}/${f.name}`);
    }
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await bucket.remove(paths.slice(i, i + 100));
      if (!error) removed += Math.min(100, paths.length - i);
    }
    await db.from("attendance").update({ selfie_path: null }).like("selfie_path", `${day.name}/%`);
  }

  await db.from("app_settings").update({ cleanup_last_run: date }).eq("id", 1);
  return removed;
}

/** Everything the 5-minute scheduler does. */
export async function runTick(db: SupabaseClient, now = new Date()) {
  const absentMarked = await markAbsentees(db, now);
  const alertsQueued = await queueAlerts(db, now);
  const sending = await sendAlerts(db, now);
  // Fees: create new dues and queue automatic reminders (before sending, so they go out in this run).
  const fees = await runFeeJob(db, now).catch((e) => {
    console.error("fee job failed", e);
    return { duesCreated: 0, feeReminders: 0 };
  });
  const notifications = await sendNotifications(db, now); // login details, class cancelled, fee reminders
  const selfiesDeleted = await cleanupSelfies(db, now);
  return { absentMarked, alertsQueued, ...sending, notifications, ...fees, selfiesDeleted };
}

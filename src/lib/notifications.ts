import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { sendTemplate, whatsappConfig } from "@/lib/whatsapp";

/*
 * WhatsApp notifications besides absent alerts (table `notifications`, migration 0012):
 *   login_details    → template student_welcome:  {{1}} institute, {{2}} student, {{3}} app link, {{4}} roll no, {{5}} PIN
 *   class_cancelled  → template class_cancelled:  {{1}} student, {{2}} batch, {{3}} date, {{4}} reason, {{5}} contact
 *   attendance_report → template attendance_report: {{1}} student, {{2}} period, {{3}} attended, {{4}} held, {{5}} %
 *   fee_reminder      → template fee_reminder:      {{1}} student, {{2}} what for, {{3}} amount due, {{4}} due date, {{5}} contact
 *                       (queued by lib/fees.ts)
 * Queued here, sent by the 5-minute job (and straight away for a single student).
 */

const MAX_ATTEMPTS = 3;
const GIVE_UP_AFTER_MS = 24 * 60 * 60_000;
const PIN_PLACEHOLDER = "******";
const PIN_INDEX = 4; // {{5}} of login_details

type Settings = { institute_name: string; contact_phone: string | null; whatsapp_enabled: boolean };

async function settings(db: SupabaseClient): Promise<Settings> {
  const { data } = await db.from("app_settings").select("institute_name, contact_phone, whatsapp_enabled").eq("id", 1).single();
  return { institute_name: data?.institute_name ?? "Ranjan Tutorials", contact_phone: data?.contact_phone ?? null, whatsapp_enabled: !!data?.whatsapp_enabled };
}

/** Why nothing can be sent right now, or null if WhatsApp is ready. */
export async function whatsappBlocked(db: SupabaseClient): Promise<string | null> {
  if (!whatsappConfig().configured) return "WhatsApp isn't connected yet (keys not set), so no message was sent.";
  if (!(await settings(db)).whatsapp_enabled) return "WhatsApp messages are turned off (Alerts page), so no message was sent.";
  return null;
}

/** The app's address as the visitor sees it, for the login link in messages. */
export async function appOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}` : (process.env.NEXT_PUBLIC_APP_URL ?? "");
}

type Row = { kind: "login_details" | "class_cancelled" | "attendance_report"; student_id: string; to_phone: string; params: string[]; dedupe_key: string; created_by: string | null };

async function insert(db: SupabaseClient, rows: Row[]): Promise<number> {
  if (rows.length === 0) return 0;
  const { data } = await db.from("notifications").upsert(rows, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("id");
  return data?.length ?? 0;
}

export type LoginStudent = {
  id: string;
  name: string;
  roll_no: string;
  parent_phone: string;
  student_phone: string | null;
  pin: string;
  /** Changes whenever the PIN changes, so a new PIN can be sent again but the same one not twice. */
  pin_set_at: string | null;
};

/**
 * Queues login details for each student: to the parent's number, and to the student's own number when it is
 * different. Returns how many messages were queued and how many students got them.
 */
export async function queueLoginDetails(
  db: SupabaseClient,
  students: LoginStudent[],
  opts: { createdBy: string | null; origin: string },
): Promise<{ messages: number; students: number }> {
  if (students.length === 0) return { messages: 0, students: 0 };
  const s = await settings(db);
  const link = `${opts.origin.replace(/\/$/, "")}/s/login`;
  const rows: Row[] = [];
  for (const st of students) {
    const phones = [st.parent_phone, st.student_phone].filter((p, i, a): p is string => !!p && a.indexOf(p) === i);
    for (const phone of phones) {
      rows.push({
        kind: "login_details",
        student_id: st.id,
        to_phone: phone,
        params: [s.institute_name, st.name, link, st.roll_no, st.pin],
        dedupe_key: `login:${st.id}:${phone}:${st.pin_set_at ?? "none"}`,
        created_by: opts.createdBy,
      });
    }
  }
  const messages = await insert(db, rows);
  if (messages > 0) {
    await db.from("students").update({ login_sent_at: new Date().toISOString() }).in("id", students.map((x) => x.id));
  }
  return { messages, students: students.length };
}

/**
 * Queues "class cancelled / holiday" for every active student of these batches (to the parent's number).
 * allBatches: one message per student saying "all classes", instead of one per batch they attend.
 */
export async function queueClassCancelled(
  db: SupabaseClient,
  batchIds: string[],
  date: string,
  status: "cancelled" | "holiday",
  note: string | null,
  createdBy: string | null,
  allBatches = false,
): Promise<number> {
  if (batchIds.length === 0) return 0;
  const s = await settings(db);
  const { data } = await db
    .from("student_batches")
    .select("batch_id, batches(name), students!inner(id, name, parent_phone, active)")
    .in("batch_id", batchIds)
    .eq("students.active", true);
  const when = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const reason = status === "holiday" ? (note ? `holiday: ${note}` : "holiday") : (note ?? "class cancelled by the institute");
  const members = (data ?? []) as unknown as { batch_id: string; batches: { name: string }; students: { id: string; name: string; parent_phone: string } }[];
  const contact = s.contact_phone || s.institute_name;
  const rows: Row[] = allBatches
    ? [...new Map(members.map((m) => [m.students.id, m])).values()].map((m) => ({
        kind: "class_cancelled" as const,
        student_id: m.students.id,
        to_phone: m.students.parent_phone,
        params: [m.students.name, "all batches", when, reason, contact],
        dedupe_key: `cancel:all:${date}:${m.students.id}`,
        created_by: createdBy,
      }))
    : members.map((m) => ({
        kind: "class_cancelled" as const,
        student_id: m.students.id,
        to_phone: m.students.parent_phone,
        params: [m.students.name, m.batches.name, when, reason, contact],
        dedupe_key: `cancel:${m.batch_id}:${date}:${m.students.id}`,
        created_by: createdBy,
      }));
  return insert(db, rows);
}

/**
 * Queues one attendance report per student (to the parent's number). Sending the same period again is ignored.
 * Returns how many were queued (0 for ones already sent).
 */
export async function queueAttendanceReports(
  db: SupabaseClient,
  students: { id: string; name: string; parent_phone: string; attended: number; held: number; pct: number }[],
  period: { from: string; to: string; label: string },
  createdBy: string | null,
): Promise<number> {
  const rows: Row[] = students
    .filter((s) => s.held > 0)
    .map((s) => ({
      kind: "attendance_report",
      student_id: s.id,
      to_phone: s.parent_phone,
      params: [s.name, period.label, String(s.attended), String(s.held), `${s.pct}%`],
      dedupe_key: `report:${s.id}:${period.from}:${period.to}`,
      created_by: createdBy,
    }));
  let queued = 0;
  for (let i = 0; i < rows.length; i += 500) queued += await insert(db, rows.slice(i, i + 500));
  return queued;
}

const hidePin = (kind: string, params: string[]) =>
  kind === "login_details" ? params.map((v, i) => (i === PIN_INDEX ? PIN_PLACEHOLDER : v)) : params;

/** Sends queued notifications (and retries failed ones up to 3 times). Called by the 5-minute job. */
export async function sendNotifications(db: SupabaseClient, now = new Date(), limit = 100, only?: string[]) {
  const result = { sent: 0, failed: 0, skipped: 0 };
  const s = await settings(db);
  if (!s.whatsapp_enabled || !whatsappConfig().configured) return result;
  const cfg = whatsappConfig();

  // Give up on old ones (a day-old cancellation or login message is no longer useful) and on interrupted sends.
  const { data: stale } = await db
    .from("notifications")
    .select("id, kind, params")
    .in("status", ["queued", "failed"])
    .lt("created_at", new Date(now.getTime() - GIVE_UP_AFTER_MS).toISOString());
  for (const n of stale ?? []) {
    await db.from("notifications").update({ status: "skipped", error: "Too old to send", params: hidePin(n.kind, n.params) }).eq("id", n.id);
  }
  await db
    .from("notifications")
    .update({ status: "failed", error: "Send interrupted" })
    .eq("status", "sending")
    .lt("created_at", new Date(now.getTime() - 10 * 60_000).toISOString());

  let q = db
    .from("notifications")
    .select("id, kind, to_phone, params, attempts, status")
    .in("status", ["queued", "failed"])
    .lt("attempts", MAX_ATTEMPTS)
    .order("created_at")
    .limit(limit);
  if (only) q = q.in("id", only);
  const { data: pending } = await q;

  for (const n of pending ?? []) {
    const { data: claimed } = await db
      .from("notifications")
      .update({ status: "sending", attempts: n.attempts + 1 })
      .eq("id", n.id)
      .eq("status", n.status)
      .eq("attempts", n.attempts)
      .select("id");
    if (!claimed?.length) continue;

    const template =
      n.kind === "login_details"
        ? cfg.loginTemplate
        : n.kind === "attendance_report"
          ? cfg.reportTemplate
          : n.kind === "fee_reminder"
            ? cfg.feeTemplate
            : cfg.cancelledTemplate;
    const res = await sendTemplate(n.to_phone, template, n.params as string[]);
    if (res.ok) {
      await db
        .from("notifications")
        .update({ status: "sent", wa_message_id: res.messageId, error: null, sent_at: new Date().toISOString(), params: hidePin(n.kind, n.params) })
        .eq("id", n.id);
      result.sent++;
    } else {
      const giveUp = res.permanent || n.attempts + 1 >= MAX_ATTEMPTS;
      await db
        .from("notifications")
        .update({ status: "failed", error: res.error, ...(giveUp ? { attempts: MAX_ATTEMPTS, params: hidePin(n.kind, n.params) } : {}) })
        .eq("id", n.id);
      result.failed++;
    }
  }
  return result;
}

/** Sends the just-queued messages for a few students straight away (instead of waiting for the 5-minute job). */
export async function sendNowFor(db: SupabaseClient, studentIds: string[]) {
  if (studentIds.length === 0 || studentIds.length > 5) return;
  const { data } = await db.from("notifications").select("id").in("student_id", studentIds).eq("status", "queued");
  const ids = (data ?? []).map((r) => r.id);
  if (ids.length) await sendNotifications(db, new Date(), ids.length, ids);
}

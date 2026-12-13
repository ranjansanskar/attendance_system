import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIST } from "@/lib/time";

/*
 * Fees (migrations 0017 + 0018).
 *   student_fees   each student's own monthly fee and due day in each batch. A batch's fee_plans row is the default
 *                  given to students who join it; after that each student's row can be changed on its own.
 *   fee_dues       one row per student per batch per month (made by syncDues), plus charges added by hand.
 *   fee_receipts   money received (mode, account, reference, cheque status); split over dues oldest first
 *                  (fee_payments). A due's paid_amount counts cash/UPI/bank/cleared cheques; pending_amount is
 *                  cheques not cleared yet. Bounced cheques count for nothing.
 *   fee_cases      a follow-up case per student, opened when a fee is overdue and closed when it is received
 *                  (syncCases), with notes in fee_followups.
 */

export type Due = {
  id: string;
  student_id: string;
  batch_id: string | null;
  period_key: string;
  label: string;
  amount: number;
  due_date: string;
  paid_amount: number;
  pending_amount: number;
  waived: boolean;
  note: string | null;
};

export type DueStatus = "paid" | "waived" | "overdue" | "due_soon" | "upcoming" | "cheque";

export type StudentFee = {
  student_id: string;
  batch_id: string;
  monthly_amount: number;
  due_day: number;
  start_month: string;
  end_month: string | null;
  active: boolean;
  note: string | null;
};

/** Days ahead that count as "due soon"; monthly dues are created this far ahead. */
export const DUE_SOON_DAYS = 7;

export const METHODS = ["cash", "upi", "bank", "cheque", "card", "other"] as const;
export type Method = (typeof METHODS)[number];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12" → "Dec 2026" */
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** ₹2,500 (no paise unless there are some). */
export function rupees(n: number): string {
  return `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Still to be received (a pending cheque doesn't count as received). */
export const balanceOf = (d: Pick<Due, "amount" | "paid_amount" | "waived">) =>
  d.waived ? 0 : Math.max(0, round2(Number(d.amount) - Number(d.paid_amount)));

/** What a new payment can still go towards (pending cheques already cover part). */
export const openOf = (d: Pick<Due, "amount" | "paid_amount" | "pending_amount" | "waived">) =>
  d.waived ? 0 : Math.max(0, round2(Number(d.amount) - Number(d.paid_amount) - Number(d.pending_amount ?? 0)));

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function dueStatus(d: Pick<Due, "amount" | "paid_amount" | "pending_amount" | "waived" | "due_date">, today = todayIST()): DueStatus {
  if (d.waived) return "waived";
  if (balanceOf(d) === 0) return "paid";
  if (openOf(d) === 0) return "cheque";
  if (d.due_date < today) return "overdue";
  if (d.due_date <= addDays(today, DUE_SOON_DAYS)) return "due_soon";
  return "upcoming";
}

/** Months "YYYY-MM" from `from` to `to`, inclusive. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  const end = to.slice(0, 7);
  for (let guard = 0; guard < 240; guard++) {
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    if (ym > end) break;
    out.push(ym);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export const monthKey = (batchId: string, ym: string) => `m:${batchId}:${ym}`;
export const dueDateOf = (ym: string, day: number) => `${ym}-${String(day).padStart(2, "0")}`;

/** The monthly dues a student's fee row should have, up to `until`. */
export function feeMonths(f: Pick<StudentFee, "batch_id" | "monthly_amount" | "due_day" | "start_month" | "end_month">, until: string) {
  const last = f.end_month && f.end_month.slice(0, 7) < until.slice(0, 7) ? f.end_month : until;
  return monthsBetween(f.start_month, last)
    .map((ym) => ({ ym, period_key: monthKey(f.batch_id, ym), due_date: dueDateOf(ym, f.due_day), amount: Number(f.monthly_amount) }))
    .filter((r) => r.due_date <= until);
}

async function chunks<T>(items: T[], size: number, fn: (part: T[]) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await fn(items.slice(i, i + size));
}

// ---------- Fees and dues ----------

/**
 * Gives each student in a batch with a default fee (fee_plans, monthly) their own fee row, if they have none:
 * the batch's amount and due day, from the batch's start month or the month they joined, whichever is later.
 */
export async function syncStudentFees(db: SupabaseClient, opts: { batchIds?: string[] } = {}) {
  let pq = db.from("fee_plans").select("batch_id, monthly_amount, due_day, start_month").eq("mode", "monthly");
  if (opts.batchIds) pq = pq.in("batch_id", opts.batchIds);
  const { data: plans, error } = await pq;
  if (error) throw new Error(error.message);
  if (!plans?.length) return 0;
  const ids = plans.map((p) => p.batch_id as string);
  const [{ data: members }, { data: have }] = await Promise.all([
    db.from("student_batches").select("student_id, batch_id, joined_on").in("batch_id", ids),
    db.from("student_fees").select("student_id, batch_id").in("batch_id", ids),
  ]);
  const exists = new Set((have ?? []).map((h) => `${h.student_id}:${h.batch_id}`));
  const planOf = new Map(plans.map((p) => [p.batch_id as string, p]));
  const rows = (members ?? [])
    .filter((m) => !exists.has(`${m.student_id}:${m.batch_id}`))
    .map((m) => {
      const p = planOf.get(m.batch_id)!;
      const joined = m.joined_on ? `${String(m.joined_on).slice(0, 7)}-01` : null;
      return {
        student_id: m.student_id,
        batch_id: m.batch_id,
        monthly_amount: p.monthly_amount,
        due_day: p.due_day,
        start_month: joined && joined > p.start_month ? joined : p.start_month,
      };
    });
  let created = 0;
  await chunks(rows, 500, async (part) => {
    const { data } = await db.from("student_fees").upsert(part, { onConflict: "student_id,batch_id", ignoreDuplicates: true }).select("student_id");
    created += data?.length ?? 0;
  });
  return created;
}

/**
 * Creates the monthly dues that should exist by now (up to DUE_SOON_DAYS ahead, or more for reminders) for every
 * active fee row of an active student who is still in that (active) batch. Existing dues are never changed here.
 */
export async function syncDues(db: SupabaseClient, opts: { studentIds?: string[]; batchIds?: string[]; today?: string; lookaheadDays?: number } = {}) {
  const today = opts.today ?? todayIST();
  const until = addDays(today, Math.max(DUE_SOON_DAYS, opts.lookaheadDays ?? 0));
  let q = db
    .from("student_fees")
    .select("student_id, batch_id, monthly_amount, due_day, start_month, end_month, students!inner(active), batches!inner(name, active)")
    .eq("active", true)
    .eq("students.active", true)
    .eq("batches.active", true);
  if (opts.studentIds) q = q.in("student_id", opts.studentIds);
  if (opts.batchIds) q = q.in("batch_id", opts.batchIds);
  const { data: fees, error } = await q;
  if (error) throw new Error(error.message);
  if (!fees?.length) return 0;

  let mq = db.from("student_batches").select("student_id, batch_id");
  if (opts.studentIds) mq = mq.in("student_id", opts.studentIds);
  if (opts.batchIds) mq = mq.in("batch_id", opts.batchIds);
  const { data: members } = await mq;
  const inBatch = new Set((members ?? []).map((m) => `${m.student_id}:${m.batch_id}`));

  const rows: { student_id: string; batch_id: string; period_key: string; label: string; amount: number; due_date: string }[] = [];
  for (const f of fees as unknown as (StudentFee & { batches: { name: string } })[]) {
    if (!inBatch.has(`${f.student_id}:${f.batch_id}`)) continue;
    for (const m of feeMonths(f, until)) {
      rows.push({ student_id: f.student_id, batch_id: f.batch_id, period_key: m.period_key, label: `${f.batches.name} · ${monthLabel(m.ym)}`, amount: m.amount, due_date: m.due_date });
    }
  }
  let created = 0;
  await chunks(rows, 500, async (part) => {
    const { data, error: e } = await db.from("fee_dues").upsert(part, { onConflict: "student_id,period_key", ignoreDuplicates: true }).select("id");
    if (e) throw new Error(e.message);
    created += data?.length ?? 0;
  });
  return created;
}

/** Ids of dues that any receipt (even a pending or bounced cheque) has gone towards: these are never deleted. */
async function withReceipts(db: SupabaseClient, dueIds: string[]) {
  const out = new Set<string>();
  await chunks(dueIds, 200, async (part) => {
    const { data } = await db.from("fee_payments").select("due_id").in("due_id", part);
    (data ?? []).forEach((r) => out.add(r.due_id));
  });
  return out;
}

/**
 * After a student's fee row changes: unpaid dues of this month and later get the new amount and due day; unpaid
 * dues outside the start–end months (or every unpaid one from this month on, if the fee is stopped) are removed.
 * Months before this one keep their amount. Returns how many dues changed.
 */
export async function repriceStudentFee(db: SupabaseClient, studentId: string, batchId: string, today = todayIST()) {
  const { data: f } = await db
    .from("student_fees")
    .select("student_id, batch_id, monthly_amount, due_day, start_month, end_month, active")
    .eq("student_id", studentId)
    .eq("batch_id", batchId)
    .maybeSingle();
  const { data: dues } = await db
    .from("fee_dues")
    .select("id, period_key, amount, due_date, paid_amount, pending_amount, waived")
    .eq("student_id", studentId)
    .like("period_key", `m:${batchId}:%`)
    .eq("waived", false)
    .eq("paid_amount", 0)
    .eq("pending_amount", 0);
  if (!dues?.length) return 0;
  const locked = await withReceipts(db, dues.map((d) => d.id));
  const thisMonth = today.slice(0, 7);
  const remove: string[] = [];
  let changed = 0;
  for (const d of dues) {
    if (locked.has(d.id)) continue;
    const ym = d.period_key.slice(-7);
    const outside = !f || ym < f.start_month.slice(0, 7) || (f.end_month && ym > f.end_month.slice(0, 7)) || (!f.active && ym >= thisMonth);
    if (outside) {
      remove.push(d.id);
      continue;
    }
    if (ym < thisMonth) continue;
    const due_date = dueDateOf(ym, f.due_day);
    if (Number(d.amount) === Number(f.monthly_amount) && d.due_date === due_date) continue;
    await db.from("fee_dues").update({ amount: f.monthly_amount, due_date }).eq("id", d.id);
    changed++;
  }
  if (remove.length) await db.from("fee_dues").delete().in("id", remove);
  return changed + remove.length;
}

/** Recomputes paid_amount (cash, UPI, bank, cleared cheques) and pending_amount (uncleared cheques) of dues. */
export async function refreshPaid(db: SupabaseClient, dueIds: string[]) {
  if (dueIds.length === 0) return;
  const { data } = await db.from("fee_payments").select("due_id, amount, fee_receipts(cheque_status)").in("due_id", dueIds);
  const sums = new Map<string, { paid: number; pending: number }>(dueIds.map((id) => [id, { paid: 0, pending: 0 }]));
  for (const p of (data ?? []) as unknown as { due_id: string; amount: number; fee_receipts: { cheque_status: string | null } | null }[]) {
    const s = sums.get(p.due_id)!;
    const status = p.fee_receipts?.cheque_status ?? null;
    if (status === "bounced") continue;
    if (status === "pending") s.pending += Number(p.amount);
    else s.paid += Number(p.amount);
  }
  for (const [id, s] of sums) await db.from("fee_dues").update({ paid_amount: round2(s.paid), pending_amount: round2(s.pending) }).eq("id", id);
}

/**
 * Splits an amount over the given dues, oldest due date first, up to what each still needs.
 * Returns the parts, and what is left over (if the amount is more than the dues need).
 */
export function allocate(dues: Pick<Due, "id" | "due_date" | "amount" | "paid_amount" | "pending_amount" | "waived">[], amount: number) {
  let left = round2(amount);
  const parts: { due_id: string; amount: number }[] = [];
  for (const d of [...dues].sort((a, b) => a.due_date.localeCompare(b.due_date))) {
    if (left <= 0) break;
    const take = Math.min(openOf(d), left);
    if (take <= 0) continue;
    parts.push({ due_id: d.id, amount: round2(take) });
    left = round2(left - take);
  }
  return { parts, left };
}

// ---------- Follow-up cases ----------

export type FollowupKind = "call" | "whatsapp" | "in_person" | "reminder" | "payment" | "system";

export async function addNote(
  db: SupabaseClient,
  studentId: string,
  note: { kind: FollowupKind; remark: string; outcome?: string | null; created_by?: string | null },
  caseId?: string | null,
) {
  let id = caseId;
  if (!id) {
    const { data } = await db.from("fee_cases").select("id").eq("student_id", studentId).eq("status", "open").maybeSingle();
    id = data?.id;
  }
  if (!id) return;
  await db.from("fee_followups").insert({ case_id: id, student_id: studentId, kind: note.kind, remark: note.remark, outcome: note.outcome ?? null, created_by: note.created_by ?? null });
}

/**
 * Opens a case for every active student with an overdue fee who has none open, and closes open cases once nothing is
 * overdue any more (received, waived, or the student left). A case closed by hand isn't reopened for the dues it
 * already covered — only when a later due becomes overdue.
 */
export async function syncCases(db: SupabaseClient, opts: { studentIds?: string[]; today?: string } = {}) {
  const today = opts.today ?? todayIST();
  let dq = db
    .from("fee_dues")
    .select("student_id, amount, paid_amount, due_date, students!inner(active)")
    .lt("due_date", today)
    .eq("waived", false);
  if (opts.studentIds) dq = dq.in("student_id", opts.studentIds);
  let cq = db.from("fee_cases").select("id, student_id, status, opened_at, closed_at, closed_reason");
  if (opts.studentIds) cq = cq.in("student_id", opts.studentIds);
  const [{ data: dues, error }, { data: cases }] = await Promise.all([dq.limit(20000), cq]);
  if (error) throw new Error(error.message);

  type D = { student_id: string; amount: number; paid_amount: number; due_date: string; students: { active: boolean } };
  const overdue = new Map<string, { amount: number; latest: string; active: boolean }>();
  for (const d of (dues ?? []) as unknown as D[]) {
    const bal = round2(Number(d.amount) - Number(d.paid_amount));
    if (bal <= 0) continue;
    const o = overdue.get(d.student_id) ?? { amount: 0, latest: "", active: d.students.active };
    o.amount = round2(o.amount + bal);
    if (d.due_date > o.latest) o.latest = d.due_date;
    overdue.set(d.student_id, o);
  }

  const open = new Map<string, { id: string; opened_at: string }>();
  const coveredUntil = new Map<string, string>(); // last hand-closed case: dues up to this date are settled
  for (const c of cases ?? []) {
    if (c.status === "open") open.set(c.student_id, c);
    else if ((c.closed_reason === "manual" || c.closed_reason === "left") && c.closed_at) {
      const d = todayIST(new Date(c.closed_at));
      if (d > (coveredUntil.get(c.student_id) ?? "")) coveredUntil.set(c.student_id, d);
    }
  }

  let opened = 0;
  let closed = 0;
  for (const [studentId, o] of overdue) {
    if (open.has(studentId) || !o.active) continue;
    const cover = coveredUntil.get(studentId);
    if (cover && o.latest <= cover) continue;
    const { data: c } = await db.from("fee_cases").insert({ student_id: studentId, open_amount: o.amount }).select("id").maybeSingle();
    if (!c) continue; // opened by a parallel run
    await addNote(db, studentId, { kind: "system", remark: `Case opened: ${rupees(o.amount)} overdue.` }, c.id);
    opened++;
  }

  for (const [studentId, c] of open) {
    const o = overdue.get(studentId);
    const left = o && !o.active;
    if (o && !left) continue;
    let reason: "paid" | "waived" | "left" = left ? "left" : "waived";
    if (!left) {
      const { count } = await db
        .from("fee_receipts")
        .select("id", { count: "exact", head: true })
        .eq("student_id", studentId)
        .gte("created_at", c.opened_at)
        .or("cheque_status.is.null,cheque_status.eq.cleared");
      if ((count ?? 0) > 0) reason = "paid";
    }
    const { data: done } = await db
      .from("fee_cases")
      .update({ status: "closed", closed_at: new Date().toISOString(), closed_reason: reason })
      .eq("id", c.id)
      .eq("status", "open")
      .select("id");
    if (!done?.length) continue;
    const remark = reason === "paid" ? "Case closed: overdue fees received ✓" : reason === "left" ? "Case closed: student marked as left." : "Case closed: overdue fees waived.";
    await db.from("fee_followups").insert({ case_id: c.id, student_id: studentId, kind: "system", remark, outcome: reason === "paid" ? "paid" : null });
    closed++;
  }
  return { opened, closed };
}

// ---------- Reminders ----------

type ReminderStudent = { id: string; name: string; parent_phone: string };

/**
 * Queues one WhatsApp fee reminder per student covering the given unpaid dues (to the parent's number).
 * Template fee_reminder: {{1}} student, {{2}} what for, {{3}} amount due, {{4}} due date, {{5}} contact.
 * At most one fee reminder per student per day (manual and automatic together). Returns how many were queued.
 */
export async function queueFeeReminders(
  db: SupabaseClient,
  dues: (Due & { students: ReminderStudent })[],
  createdBy: string | null,
  today = todayIST(),
): Promise<number> {
  const { data: s } = await db.from("app_settings").select("institute_name, contact_phone").eq("id", 1).single();
  const contact = s?.contact_phone || s?.institute_name || "the office";
  const groups = new Map<string, (Due & { students: ReminderStudent })[]>();
  for (const d of dues) {
    if (openOf(d) <= 0) continue;
    groups.set(d.student_id, [...(groups.get(d.student_id) ?? []), d]);
  }
  const rows = [...groups.values()].map((list) => {
    list.sort((a, b) => a.due_date.localeCompare(b.due_date));
    const st = list[0].students;
    const total = list.reduce((sum, d) => sum + openOf(d), 0);
    const what = list.length <= 3 ? list.map((d) => d.label).join(", ") : `${list.slice(0, 2).map((d) => d.label).join(", ")} and ${list.length - 2} more`;
    const [y, m, day] = list[0].due_date.split("-");
    return {
      kind: "fee_reminder",
      student_id: st.id,
      to_phone: st.parent_phone,
      params: [st.name, what, rupees(total), `${day}/${m}/${y}`, contact],
      dedupe_key: `fee:${st.id}:${today}`,
      created_by: createdBy,
    };
  });
  const queuedFor: string[] = [];
  await chunks(rows, 500, async (part) => {
    const { data, error } = await db.from("notifications").upsert(part, { onConflict: "dedupe_key", ignoreDuplicates: true }).select("student_id");
    if (error) throw new Error(error.message);
    (data ?? []).forEach((r) => queuedFor.push(r.student_id));
  });
  for (const r of rows.filter((x) => queuedFor.includes(x.student_id))) {
    await addNote(db, r.student_id, { kind: "reminder", remark: `WhatsApp fee reminder sent to ${r.to_phone}: ${r.params[2]} for ${r.params[1]}.`, created_by: createdBy });
  }
  return queuedFor.length;
}

export const DUE_SELECT =
  "id, student_id, batch_id, period_key, label, amount, due_date, paid_amount, pending_amount, waived, note, students!inner(id, name, roll_no, parent_phone, active)";

/**
 * From the 5-minute job: fee rows for new batch members, new dues, open/close follow-up cases, and (when
 * automatic reminders are on) reminders N days before a due date, on it, and N days after it if still unpaid.
 */
export async function runFeeJob(db: SupabaseClient, now = new Date()) {
  const today = todayIST(now);
  const { data: s, error } = await db
    .from("app_settings")
    .select("fee_auto_reminders, fee_remind_days_before, fee_remind_overdue_days, whatsapp_enabled")
    .eq("id", 1)
    .single();
  if (error || !s) return { duesCreated: 0, feeReminders: 0 }; // migrations not run yet

  await syncStudentFees(db);
  const duesCreated = await syncDues(db, { today, lookaheadDays: s.fee_remind_days_before });
  await syncCases(db, { today });
  if (!s.fee_auto_reminders || !s.whatsapp_enabled) return { duesCreated, feeReminders: 0 };

  const dates = [today];
  if (s.fee_remind_days_before > 0) dates.push(addDays(today, s.fee_remind_days_before));
  if (s.fee_remind_overdue_days > 0) dates.push(addDays(today, -s.fee_remind_overdue_days));
  const { data: dues } = await db.from("fee_dues").select(DUE_SELECT).in("due_date", dates).eq("waived", false).eq("students.active", true);
  const feeReminders = await queueFeeReminders(db, (dues ?? []) as unknown as (Due & { students: ReminderStudent })[], null, today);
  return { duesCreated, feeReminders };
}

/** Everything a fees page needs to be current, for some students or all. */
export async function refreshFees(db: SupabaseClient, opts: { studentIds?: string[]; batchIds?: string[] } = {}) {
  await syncStudentFees(db, { batchIds: opts.batchIds });
  await syncDues(db, opts);
  await syncCases(db, { studentIds: opts.studentIds });
}

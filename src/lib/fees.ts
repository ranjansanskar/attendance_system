import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIST } from "@/lib/time";

/*
 * Fees (migration 0017). Each batch can have a fee plan:
 *   monthly       monthly_amount due on due_day of every month from start_month
 *   installments  a fixed list of (label, amount, due date)
 * A student can have a custom fee per batch (fee_overrides): the monthly amount, or the course total for
 * installments (split across the installments in the same proportions).
 * syncDues() turns plans into fee_dues rows (one per student per month / installment); it is safe to run often.
 */

export type FeePlan = {
  batch_id: string;
  mode: "monthly" | "installments";
  monthly_amount: number | null;
  due_day: number | null;
  start_month: string | null;
};
export type Installment = { id: string; batch_id: string; label: string; amount: number; due_date: string };

export type Due = {
  id: string;
  student_id: string;
  batch_id: string | null;
  period_key: string;
  label: string;
  amount: number;
  due_date: string;
  paid_amount: number;
  waived: boolean;
  note: string | null;
};

export type DueStatus = "paid" | "waived" | "overdue" | "due_soon" | "upcoming" | "partial";

/** Days ahead that count as "due soon", and how far ahead monthly dues are created. */
export const DUE_SOON_DAYS = 7;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12" → "Dec 2026" */
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** ₹2,500 (no paise unless there are some). */
export function rupees(n: number): string {
  return `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

export const balanceOf = (d: Pick<Due, "amount" | "paid_amount" | "waived">) =>
  d.waived ? 0 : Math.max(0, Number(d.amount) - Number(d.paid_amount));

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function dueStatus(d: Pick<Due, "amount" | "paid_amount" | "waived" | "due_date">, today = todayIST()): DueStatus {
  if (d.waived) return "waived";
  if (balanceOf(d) === 0) return "paid";
  if (d.due_date < today) return "overdue";
  if (d.due_date <= addDays(today, DUE_SOON_DAYS)) return "due_soon";
  return Number(d.paid_amount) > 0 ? "partial" : "upcoming";
}

/** Months "YYYY-MM" from `from` to `to`, inclusive. */
function monthsBetween(from: string, to: string): string[] {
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

/** Splits a custom course total across installments in the plan's proportions (whole rupees; the last gets the rest). */
export function splitTotal(installments: Pick<Installment, "id" | "amount">[], total: number): Map<string, number> {
  const planTotal = installments.reduce((s, i) => s + Number(i.amount), 0);
  const out = new Map<string, number>();
  let used = 0;
  installments.forEach((inst, idx) => {
    const share =
      idx === installments.length - 1
        ? Math.max(0, Math.round((total - used) * 100) / 100)
        : planTotal > 0
          ? Math.round((Number(inst.amount) / planTotal) * total)
          : Math.round(total / installments.length);
    used += share;
    out.set(inst.id, share);
  });
  return out;
}

type Member = { student_id: string; batch_id: string; joined_on: string | null };

/** What a student should be charged for each due of a batch's plan, given an optional custom amount. */
function planDues(
  plan: FeePlan,
  installments: Installment[],
  batchName: string,
  override: number | null,
  joinedOn: string | null,
  until: string,
) {
  const rows: { period_key: string; label: string; amount: number; due_date: string }[] = [];
  if (plan.mode === "monthly" && plan.start_month && plan.due_day && plan.monthly_amount != null) {
    const start = joinedOn && joinedOn.slice(0, 7) > plan.start_month.slice(0, 7) ? joinedOn : plan.start_month;
    for (const ym of monthsBetween(start, until)) {
      const due_date = `${ym}-${String(plan.due_day).padStart(2, "0")}`;
      if (due_date > until) continue;
      rows.push({ period_key: `m:${ym}`, label: `${batchName} · ${monthLabel(ym)}`, amount: override ?? Number(plan.monthly_amount), due_date });
    }
  } else if (plan.mode === "installments") {
    const custom = override != null ? splitTotal(installments, override) : null;
    for (const i of installments) {
      rows.push({ period_key: `i:${i.id}`, label: `${batchName} · ${i.label}`, amount: custom?.get(i.id) ?? Number(i.amount), due_date: i.due_date });
    }
  }
  return rows;
}

async function loadPlans(db: SupabaseClient, batchIds?: string[]) {
  let pq = db.from("fee_plans").select("batch_id, mode, monthly_amount, due_day, start_month, batches!inner(name, active)").eq("batches.active", true);
  if (batchIds) pq = pq.in("batch_id", batchIds);
  const { data: plans, error } = await pq;
  if (error) throw new Error(error.message);
  const ids = (plans ?? []).map((p) => p.batch_id as string);
  if (ids.length === 0) return { plans: [], installments: [], overrides: new Map<string, number>() };
  const [{ data: inst }, { data: ov }] = await Promise.all([
    db.from("fee_installments").select("id, batch_id, label, amount, due_date").in("batch_id", ids).order("due_date"),
    db.from("fee_overrides").select("student_id, batch_id, amount").in("batch_id", ids),
  ]);
  return {
    plans: (plans ?? []) as unknown as (FeePlan & { batches: { name: string } })[],
    installments: (inst ?? []) as Installment[],
    overrides: new Map((ov ?? []).map((o) => [`${o.student_id}:${o.batch_id}`, Number(o.amount)])),
  };
}

/**
 * Creates the dues that should exist by now for every active student in batches with a fee plan: monthly dues up to
 * DUE_SOON_DAYS ahead (so "due soon" and reminders before the date work), and every installment. Existing dues are
 * never changed here. Returns how many new dues were created.
 */
export async function syncDues(db: SupabaseClient, opts: { batchIds?: string[]; today?: string; lookaheadDays?: number } = {}) {
  const today = opts.today ?? todayIST();
  const until = addDays(today, Math.max(DUE_SOON_DAYS, opts.lookaheadDays ?? 0));
  const { plans, installments, overrides } = await loadPlans(db, opts.batchIds);
  if (plans.length === 0) return 0;

  const { data: members } = await db
    .from("student_batches")
    .select("student_id, batch_id, joined_on, students!inner(active)")
    .in("batch_id", plans.map((p) => p.batch_id))
    .eq("students.active", true);

  const rows: Omit<Due, "id" | "paid_amount" | "waived" | "note">[] = [];
  for (const plan of plans) {
    const inst = installments.filter((i) => i.batch_id === plan.batch_id);
    for (const m of ((members ?? []) as unknown as Member[]).filter((x) => x.batch_id === plan.batch_id)) {
      const override = overrides.get(`${m.student_id}:${plan.batch_id}`) ?? null;
      for (const r of planDues(plan, inst, plan.batches.name, override, m.joined_on, until)) {
        rows.push({ student_id: m.student_id, batch_id: plan.batch_id, ...r });
      }
    }
  }
  let created = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const { data, error } = await db
      .from("fee_dues")
      .upsert(rows.slice(i, i + 500), { onConflict: "student_id,period_key", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(error.message);
    created += data?.length ?? 0;
  }
  return created;
}

/**
 * After a plan or a custom fee changes: sets the amount of dues nothing has been paid on yet (and not waived) to the
 * new fee. A plan change only touches dues from today on (a fee rise doesn't rewrite past months); a student's
 * custom fee applies to all their unpaid dues in that batch. Labels follow installment renames too.
 */
export async function repriceDues(db: SupabaseClient, batchId: string, opts: { studentId?: string; fromDate?: string } = {}) {
  const { plans, installments, overrides } = await loadPlans(db, [batchId]);
  const plan = plans[0];
  if (!plan) return 0;
  const inst = installments.filter((i) => i.batch_id === batchId);

  let q = db.from("fee_dues").select("id, student_id, period_key, label, amount, due_date").eq("batch_id", batchId).eq("paid_amount", 0).eq("waived", false);
  if (opts.studentId) q = q.eq("student_id", opts.studentId);
  if (opts.fromDate) q = q.gte("due_date", opts.fromDate);
  const { data: dues } = await q;

  let changed = 0;
  const byStudent = new Map<string, Map<string, { label: string; amount: number; due_date: string }>>();
  for (const d of dues ?? []) {
    if (!byStudent.has(d.student_id)) {
      const override = overrides.get(`${d.student_id}:${batchId}`) ?? null;
      const far = "2100-01-01";
      byStudent.set(d.student_id, new Map(planDues(plan, inst, plan.batches.name, override, null, far).map((r) => [r.period_key, r])));
    }
    const want = byStudent.get(d.student_id)!.get(d.period_key);
    if (!want) continue; // a hand-added charge, or a month/installment no longer in the plan
    if (Number(d.amount) === want.amount && d.label === want.label && d.due_date === want.due_date) continue;
    await db.from("fee_dues").update({ amount: want.amount, label: want.label, due_date: want.due_date }).eq("id", d.id);
    changed++;
  }
  return changed;
}

/** Recomputes a due's paid amount from its payments. */
export async function refreshPaid(db: SupabaseClient, dueId: string) {
  const { data } = await db.from("fee_payments").select("amount").eq("due_id", dueId);
  const paid = (data ?? []).reduce((s, p) => s + Number(p.amount), 0);
  await db.from("fee_dues").update({ paid_amount: Math.round(paid * 100) / 100 }).eq("id", dueId);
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
    if (balanceOf(d) <= 0) continue;
    groups.set(d.student_id, [...(groups.get(d.student_id) ?? []), d]);
  }
  const rows = [...groups.values()].map((list) => {
    list.sort((a, b) => a.due_date.localeCompare(b.due_date));
    const st = list[0].students;
    const total = list.reduce((sum, d) => sum + balanceOf(d), 0);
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
  let queued = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const { data, error } = await db
      .from("notifications")
      .upsert(rows.slice(i, i + 500), { onConflict: "dedupe_key", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(error.message);
    queued += data?.length ?? 0;
  }
  return queued;
}

export const DUE_SELECT = "id, student_id, batch_id, period_key, label, amount, due_date, paid_amount, waived, note, students!inner(id, name, roll_no, parent_phone, active)";

/**
 * Daily (from the 5-minute job): creates new dues, and when automatic reminders are on, reminds parents
 * N days before a due date, on the date, and N days after it if still unpaid.
 */
export async function runFeeJob(db: SupabaseClient, now = new Date()) {
  const today = todayIST(now);
  const { data: s, error } = await db
    .from("app_settings")
    .select("fee_auto_reminders, fee_remind_days_before, fee_remind_overdue_days, whatsapp_enabled")
    .eq("id", 1)
    .single();
  if (error || !s) return { duesCreated: 0, feeReminders: 0 }; // migration 0017 not run yet

  const duesCreated = await syncDues(db, { today, lookaheadDays: s.fee_remind_days_before });
  if (!s.fee_auto_reminders || !s.whatsapp_enabled) return { duesCreated, feeReminders: 0 };

  const dates = [today];
  if (s.fee_remind_days_before > 0) dates.push(addDays(today, s.fee_remind_days_before));
  if (s.fee_remind_overdue_days > 0) dates.push(addDays(today, -s.fee_remind_overdue_days));
  const { data: dues } = await db
    .from("fee_dues")
    .select(DUE_SELECT)
    .in("due_date", dates)
    .eq("waived", false)
    .eq("students.active", true);
  const feeReminders = await queueFeeReminders(db, (dues ?? []) as unknown as (Due & { students: ReminderStudent })[], null, today);
  return { duesCreated, feeReminders };
}

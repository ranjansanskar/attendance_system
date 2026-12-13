import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayIST } from "@/lib/time";
import { balanceOf, daysBetween, type Method } from "@/lib/fees";

// ---------- Follow-up cases ----------

export type Note = {
  id: string;
  case_id: string;
  kind: "call" | "whatsapp" | "in_person" | "reminder" | "payment" | "system";
  spoke_with: string | null;
  outcome: "promised" | "more_time" | "not_reachable" | "dispute" | "paid" | "other" | null;
  promised_date: string | null;
  promised_amount: number | null;
  next_followup_date: string | null;
  remark: string | null;
  created_at: string;
  staff: { name: string } | null;
};

/** broken = promised date passed, still unpaid; due = follow up today (or overdue follow-up); new = nobody has called yet. */
export type CaseFlag = "broken" | "due" | "new" | "waiting" | "closed";

export type CaseRow = {
  id: string;
  student: { id: string; name: string; roll_no: string; parent_name: string | null; parent_phone: string; active: boolean };
  status: "open" | "closed";
  opened_at: string;
  open_amount: number | null;
  closed_at: string | null;
  closed_reason: "paid" | "waived" | "left" | "manual" | null;
  closing_note: string | null;
  notes: Note[];
  /** Latest note written by staff (call / WhatsApp / in person). */
  last: Note | null;
  promise: { date: string; amount: number | null } | null;
  next: string | null;
  flag: CaseFlag;
  overdue: number;
  oldestDue: string | null;
  daysOverdue: number;
  batches: string[];
};

const STAFF_KINDS = new Set(["call", "whatsapp", "in_person"]);

export const FLAG_ORDER: Record<CaseFlag, number> = { broken: 0, due: 1, new: 2, waiting: 3, closed: 4 };

export async function loadCases(
  db: SupabaseClient,
  opts: { status?: "open" | "closed" | "all"; studentIds?: string[]; since?: string; today?: string } = {},
): Promise<CaseRow[]> {
  const today = opts.today ?? todayIST();
  let q = db
    .from("fee_cases")
    .select("id, student_id, status, opened_at, open_amount, closed_at, closed_reason, closing_note, students!inner(id, name, roll_no, parent_name, parent_phone, active, student_batches(batches(name)))")
    .order("opened_at", { ascending: false })
    .limit(2000);
  if (opts.status && opts.status !== "all") q = q.eq("status", opts.status);
  if (opts.studentIds) q = q.in("student_id", opts.studentIds);
  if (opts.since) q = q.or(`status.eq.open,closed_at.gte.${opts.since}`);
  const { data: cases, error } = await q;
  if (error) throw new Error(error.message);
  if (!cases?.length) return [];

  const ids = cases.map((c) => c.id);
  const studentIds = [...new Set(cases.map((c) => c.student_id))];
  const notes: Note[] = [];
  const dues: { student_id: string; amount: number; paid_amount: number; waived: boolean; due_date: string }[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db
      .from("fee_followups")
      .select("id, case_id, kind, spoke_with, outcome, promised_date, promised_amount, next_followup_date, remark, created_at, staff:created_by(name)")
      .in("case_id", ids.slice(i, i + 200))
      .order("created_at");
    notes.push(...((data ?? []) as unknown as Note[]));
  }
  for (let i = 0; i < studentIds.length; i += 200) {
    const { data } = await db
      .from("fee_dues")
      .select("student_id, amount, paid_amount, waived, due_date")
      .in("student_id", studentIds.slice(i, i + 200))
      .lt("due_date", today)
      .eq("waived", false);
    dues.push(...((data ?? []) as typeof dues));
  }

  return (cases as unknown as (Omit<CaseRow, "student" | "notes" | "last" | "promise" | "next" | "flag" | "overdue" | "oldestDue" | "daysOverdue" | "batches"> & {
    student_id: string;
    students: CaseRow["student"] & { student_batches: { batches: { name: string } | null }[] };
  })[]).map((c) => {
    const own = notes.filter((n) => n.case_id === c.id);
    const staffNotes = own.filter((n) => STAFF_KINDS.has(n.kind));
    const last = staffNotes.at(-1) ?? null;
    const promiseNote = [...staffNotes].reverse().find((n) => n.promised_date);
    const promise = promiseNote ? { date: promiseNote.promised_date!, amount: promiseNote.promised_amount } : null;
    const next = last?.next_followup_date ?? null;
    const unpaid = dues.filter((d) => d.student_id === c.student_id && balanceOf(d) > 0);
    const overdue = unpaid.reduce((s, d) => s + balanceOf(d), 0);
    const oldestDue = unpaid.map((d) => d.due_date).sort()[0] ?? null;
    let flag: CaseFlag = "closed";
    if (c.status === "open") {
      if (promise && promise.date < today) flag = "broken";
      else if (!last) flag = "new";
      else if ((next && next <= today) || (!next && !(promise && promise.date >= today))) flag = "due";
      else flag = "waiting";
    }
    const { student_batches, ...student } = c.students;
    return {
      ...c,
      student,
      notes: own,
      last,
      promise,
      next,
      flag,
      overdue,
      oldestDue,
      daysOverdue: oldestDue ? daysBetween(oldestDue, today) : 0,
      batches: student_batches.map((sb) => sb.batches?.name).filter((n): n is string => !!n),
    };
  });
}

// ---------- Collections ----------

export type ReceiptRow = {
  id: string;
  receipt_no: number;
  student_id: string;
  amount: number;
  paid_on: string;
  method: Method;
  account_id: string | null;
  reference: string | null;
  cheque_bank: string | null;
  cheque_date: string | null;
  cheque_status: "pending" | "cleared" | "bounced" | null;
  note: string | null;
  created_at: string;
  students: { name: string; roll_no: string };
  payment_accounts: { name: string } | null;
  staff: { name: string } | null;
  fee_payments: { amount: number; fee_dues: { label: string; batch_id: string | null } | null }[];
};

export const RECEIPT_SELECT =
  "id, receipt_no, student_id, amount, paid_on, method, account_id, reference, cheque_bank, cheque_date, cheque_status, note, created_at, students(name, roll_no), payment_accounts(name), staff:received_by(name), fee_payments(amount, fee_dues(label, batch_id))";

export type FeeFilters = { from: string; to: string; batchIds: string[] | null; account?: string; method?: string };

/** Receipts dated in the range, narrowed to batches (the part of each receipt that went to those batches). */
export async function loadReceipts(db: SupabaseClient, f: FeeFilters) {
  let q = db.from("fee_receipts").select(RECEIPT_SELECT).gte("paid_on", f.from).lte("paid_on", f.to).order("paid_on", { ascending: false }).order("receipt_no", { ascending: false }).limit(5000);
  if (f.account) q = q.eq("account_id", f.account);
  if (f.method) q = q.eq("method", f.method);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as ReceiptRow[];
  if (!f.batchIds) return rows.map((r) => ({ ...r, inScope: Number(r.amount) }));
  const scope = new Set(f.batchIds);
  return rows
    .map((r) => ({ ...r, inScope: r.fee_payments.filter((p) => p.fee_dues?.batch_id && scope.has(p.fee_dues.batch_id)).reduce((s, p) => s + Number(p.amount), 0) }))
    .filter((r) => r.inScope > 0);
}

/** Totals that count: everything except bounced cheques; pending cheques shown on their own. */
export function collectionTotals(rows: (ReceiptRow & { inScope: number })[]) {
  const by = (key: (r: ReceiptRow) => string) => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.cheque_status !== "bounced" && r.cheque_status !== "pending") m.set(key(r), (m.get(key(r)) ?? 0) + r.inScope);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const sum = (pred: (r: ReceiptRow) => boolean) => rows.filter(pred).reduce((s, r) => s + r.inScope, 0);
  return {
    received: sum((r) => r.cheque_status !== "bounced" && r.cheque_status !== "pending"),
    pendingCheques: sum((r) => r.cheque_status === "pending"),
    bounced: sum((r) => r.cheque_status === "bounced"),
    byAccount: by((r) => r.payment_accounts?.name ?? "No account recorded"),
    byMethod: by((r) => r.method),
  };
}

// ---------- The fee report ----------

export type FeeReportParams = { from: string; to: string; batch?: string; centre?: string; account?: string; method?: string; today?: string };

export type OutstandingRow = {
  student: { id: string; name: string; roll_no: string; parent_phone: string };
  batches: string[];
  overdue: number;
  upcoming: number;
  oldestDue: string | null;
  daysOverdue: number;
  case: CaseRow | null;
};

/** Collections in a date range, what is outstanding today, and the follow-up cases active in the range. */
export async function buildFeeReport(db: SupabaseClient, p: FeeReportParams) {
  const today = p.today ?? todayIST();
  // Batches in scope (null = all).
  let batchIds: string[] | null = null;
  let scopeLabel = "All batches";
  if (p.batch) {
    const { data } = await db.from("batches").select("name").eq("id", p.batch).maybeSingle();
    batchIds = [p.batch];
    scopeLabel = data?.name ?? "Batch";
  } else if (p.centre) {
    const [{ data: c }, { data: bs }] = await Promise.all([
      db.from("centres").select("name").eq("id", p.centre).maybeSingle(),
      db.from("batches").select("id").eq("centre_id", p.centre),
    ]);
    batchIds = (bs ?? []).map((b) => b.id);
    scopeLabel = `${c?.name ?? "Centre"} (all batches)`;
  }

  const receipts = await loadReceipts(db, { from: p.from, to: p.to, batchIds, account: p.account, method: p.method });
  const totals = collectionTotals(receipts);

  // Outstanding today.
  let dq = db
    .from("fee_dues")
    .select("student_id, batch_id, amount, paid_amount, waived, due_date, batches(name), students!inner(id, name, roll_no, parent_phone, active)")
    .eq("waived", false)
    .eq("students.active", true)
    .limit(20000);
  if (batchIds) dq = dq.in("batch_id", batchIds.length ? batchIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data: dues } = await dq;
  type D = { student_id: string; amount: number; paid_amount: number; waived: boolean; due_date: string; batches: { name: string } | null; students: OutstandingRow["student"] };
  const byStudent = new Map<string, OutstandingRow>();
  for (const d of (dues ?? []) as unknown as D[]) {
    const bal = balanceOf(d);
    if (bal <= 0) continue;
    const r = byStudent.get(d.student_id) ?? { student: d.students, batches: [], overdue: 0, upcoming: 0, oldestDue: null, daysOverdue: 0, case: null };
    if (d.due_date < today) {
      r.overdue += bal;
      if (!r.oldestDue || d.due_date < r.oldestDue) r.oldestDue = d.due_date;
    } else r.upcoming += bal;
    if (d.batches && !r.batches.includes(d.batches.name)) r.batches.push(d.batches.name);
    byStudent.set(d.student_id, r);
  }

  const studentsInScope = batchIds
    ? new Set(((await db.from("student_batches").select("student_id").in("batch_id", batchIds.length ? batchIds : ["00000000-0000-0000-0000-000000000000"])).data ?? []).map((r) => r.student_id))
    : null;
  const cases = (await loadCases(db, { status: "all", since: p.from, today })).filter(
    (c) => (!studentsInScope || studentsInScope.has(c.student.id)) && c.opened_at.slice(0, 10) <= p.to,
  );
  const openCase = new Map(cases.filter((c) => c.status === "open").map((c) => [c.student.id, c]));
  const outstanding = [...byStudent.values()]
    .map((r) => ({ ...r, case: openCase.get(r.student.id) ?? null, daysOverdue: r.oldestDue ? daysBetween(r.oldestDue, today) : 0 }))
    .sort((a, b) => b.overdue - a.overdue || b.upcoming - a.upcoming);

  return { scopeLabel, receipts, totals, outstanding, cases, today };
}

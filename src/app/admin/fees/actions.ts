"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayIST } from "@/lib/time";
import { whatsappBlocked, sendNowFor } from "@/lib/notifications";
import {
  addNote,
  allocate,
  DUE_SELECT,
  METHODS,
  openOf,
  queueFeeReminders,
  refreshPaid,
  repriceStudentFee,
  rupees,
  syncCases,
  syncDues,
  syncStudentFees,
  type Due,
} from "@/lib/fees";
import type { ActionState } from "@/components/ui";

const money = z.preprocess((v) => (typeof v === "string" ? v.replace(/[₹,\s]/g, "") : v), z.coerce.number().min(0, "Amount can't be negative").max(10_000_000));
const positive = money.refine((n) => n > 0, "Enter the amount");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const optDate = z.preprocess((v) => (v === "" || v == null ? null : v), isoDate.nullable());
const optMonth = z.preprocess((v) => (v === "" || v == null ? null : v), z.string().regex(/^\d{4}-\d{2}$/).nullable());
const dueDay = z.coerce.number().int().min(1, "Due day must be 1–28").max(28, "Due day must be 1–28 (so it exists in every month)");
const text = (max: number) => z.preprocess((v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null), z.string().nullable());

const METHOD_NAME: Record<string, string> = { cash: "cash", upi: "UPI", bank: "bank transfer", cheque: "cheque", card: "card", other: "other" };

function refresh(studentId?: string) {
  revalidatePath("/admin/fees", "layout");
  if (studentId) revalidatePath(`/admin/fees/students/${studentId}`);
}

// ---------- Batch default fee ----------

/** A batch's default fee: given to each student who joins (or is in) the batch and has no fee of their own yet. */
export async function saveBatchDefault(batchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = z
    .object({ monthly_amount: money, due_day: dueDay, start_month: z.string().regex(/^\d{4}-\d{2}$/, "Pick the first month to charge") })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { monthly_amount, due_day, start_month } = parsed.data;
  const db = createAdminClient();
  const { error } = await db.from("fee_plans").upsert({
    batch_id: batchId,
    mode: "monthly",
    monthly_amount,
    due_day,
    start_month: `${start_month}-01`,
    updated_at: new Date().toISOString(),
  });
  if (error) return { error: error.message };

  let updated = 0;
  if (formData.get("apply_all") === "on") {
    const { data: rows } = await db.from("student_fees").update({ monthly_amount, due_day, updated_at: new Date().toISOString() }).eq("batch_id", batchId).select("student_id");
    for (const r of rows ?? []) await repriceStudentFee(db, r.student_id, batchId);
    updated = rows?.length ?? 0;
  }
  try {
    const created = await syncStudentFees(db, { batchIds: [batchId] });
    await syncDues(db, { batchIds: [batchId] });
    await syncCases(db);
    refresh();
    return { ok: `Saved. ${created} student${created === 1 ? "" : "s"} given this fee${updated ? `, ${updated} updated to it` : ""}.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Removes the default only: students keep their own fees (stop them one by one if needed). */
export async function removeBatchDefault(batchId: string) {
  await requireAdmin();
  await createAdminClient().from("fee_plans").delete().eq("batch_id", batchId);
  refresh();
}

// ---------- Each student's own fee ----------

const FeeRow = z.object({
  monthly_amount: money,
  due_day: dueDay,
  start_month: z.string().regex(/^\d{4}-\d{2}$/, "Pick the first month"),
  end_month: optMonth,
  active: z.boolean(),
  note: text(100),
});

async function writeFee(db: ReturnType<typeof createAdminClient>, studentId: string, batchId: string, row: z.infer<typeof FeeRow>) {
  if (row.end_month && row.end_month < row.start_month) throw new Error("The last month is before the first month.");
  const { error } = await db.from("student_fees").upsert({
    student_id: studentId,
    batch_id: batchId,
    monthly_amount: row.monthly_amount,
    due_day: row.due_day,
    start_month: `${row.start_month}-01`,
    end_month: row.end_month ? `${row.end_month}-01` : null,
    active: row.active,
    note: row.note,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  return repriceStudentFee(db, studentId, batchId);
}

/** One student's fee in one batch (their page). */
export async function saveStudentFee(studentId: string, batchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const raw = Object.fromEntries(formData);
  const parsed = FeeRow.safeParse({ ...raw, active: raw.active === "on" });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const db = createAdminClient();
  try {
    const changed = await writeFee(db, studentId, batchId, parsed.data);
    await syncDues(db, { studentIds: [studentId] });
    await syncCases(db, { studentIds: [studentId] });
    refresh(studentId);
    return { ok: `Saved${changed ? `; ${changed} unpaid due${changed === 1 ? "" : "s"} updated` : ""}.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Every student's fee in a batch at once (Fee setup → batch). Only rows that changed are written. */
export async function saveBatchStudentFees(batchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const db = createAdminClient();
  const ids = formData.getAll("sid").map(String);
  const { data: current } = await db.from("student_fees").select("student_id, monthly_amount, due_day, start_month, end_month, active, note").eq("batch_id", batchId);
  const now = new Map((current ?? []).map((c) => [c.student_id, c]));
  let saved = 0;
  try {
    for (const id of ids) {
      const g = (k: string) => formData.get(`${k}_${id}`);
      if (String(g("monthly_amount") ?? "").trim() === "") continue; // no fee for this student
      const parsed = FeeRow.safeParse({
        monthly_amount: g("monthly_amount"),
        due_day: g("due_day"),
        start_month: g("start_month"),
        end_month: g("end_month"),
        active: g("active") === "on",
        note: g("note") ?? now.get(id)?.note ?? null,
      });
      if (!parsed.success) return { error: `${String(g("name") ?? "A student")}: ${parsed.error.issues[0].message}` };
      const c = now.get(id);
      const r = parsed.data;
      const same =
        c &&
        Number(c.monthly_amount) === r.monthly_amount &&
        c.due_day === r.due_day &&
        c.start_month.slice(0, 7) === r.start_month &&
        (c.end_month?.slice(0, 7) ?? null) === r.end_month &&
        c.active === r.active;
      if (same) continue;
      await writeFee(db, id, batchId, r);
      saved++;
    }
    await syncDues(db, { batchIds: [batchId] });
    await syncCases(db);
    refresh();
    return { ok: saved ? `Saved ${saved} student${saved === 1 ? "" : "s"}' fees.` : "Nothing changed." };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------- Receipts ----------

/** Money received from a student: one receipt, split over the ticked dues, oldest first. */
export async function receivePayment(studentId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { staff } = await requireAdmin();
  const raw = Object.fromEntries(formData);
  const parsed = z
    .object({
      amount: positive,
      paid_on: isoDate,
      method: z.enum(METHODS),
      account_id: z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable()),
      reference: text(100),
      cheque_bank: text(80),
      cheque_date: optDate,
      note: text(200),
    })
    .safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const p = parsed.data;
  if (p.paid_on > todayIST()) return { error: "The payment date can't be in the future." };

  const db = createAdminClient();
  const { count: accounts } = await db.from("payment_accounts").select("id", { count: "exact", head: true }).eq("active", true);
  if ((accounts ?? 0) > 0 && !p.account_id) return { error: "Choose the account the money was received in." };
  if (p.method === "cheque" && !p.reference) return { error: "Enter the cheque number." };
  if ((p.method === "upi" || p.method === "bank") && !p.reference) return { error: "Enter the UTR / transaction ID (it's how you match it in the bank statement)." };

  const dueIds = formData.getAll("due_id").map(String);
  if (dueIds.length === 0) return { error: "Tick the fees this payment is for." };
  const { data: dues } = await db.from("fee_dues").select("id, due_date, amount, paid_amount, pending_amount, waived, label").eq("student_id", studentId).in("id", dueIds);
  const { parts, left } = allocate((dues ?? []) as Due[], p.amount);
  if (left > 0) {
    const open = (dues ?? []).reduce((s, d) => s + openOf(d as Due), 0);
    return { error: `The ticked fees need only ${rupees(open)}. Tick more fees, or add a charge for the extra ${rupees(left)}.` };
  }

  const { data: receipt, error } = await db
    .from("fee_receipts")
    .insert({
      student_id: studentId,
      amount: p.amount,
      paid_on: p.paid_on,
      method: p.method,
      account_id: p.account_id,
      reference: p.reference,
      cheque_bank: p.method === "cheque" ? p.cheque_bank : null,
      cheque_date: p.method === "cheque" ? p.cheque_date : null,
      cheque_status: p.method === "cheque" ? "pending" : null,
      cheque_status_at: p.method === "cheque" ? new Date().toISOString() : null,
      note: p.note,
      received_by: staff.id,
    })
    .select("id, receipt_no, payment_accounts(name)")
    .single();
  if (error || !receipt) return { error: error?.message ?? "Couldn't save the receipt." };
  const { error: e2 } = await db.from("fee_payments").insert(parts.map((x) => ({ receipt_id: receipt.id, due_id: x.due_id, amount: x.amount })));
  if (e2) {
    await db.from("fee_receipts").delete().eq("id", receipt.id);
    return { error: e2.message };
  }
  await refreshPaid(db, parts.map((x) => x.due_id));

  const account = (receipt.payment_accounts as unknown as { name: string } | null)?.name;
  const labels = parts.map((x) => (dues ?? []).find((d) => d.id === x.due_id)?.label).filter(Boolean).join(", ");
  await addNote(db, studentId, {
    kind: "payment",
    remark: `${rupees(p.amount)} received by ${METHOD_NAME[p.method]}${account ? ` into ${account}` : ""}${p.reference ? ` (ref ${p.reference})` : ""}, receipt #${receipt.receipt_no}, for ${labels}.${p.method === "cheque" ? " Cheque not cleared yet." : ""}`,
    created_by: staff.id,
  });
  await syncCases(db, { studentIds: [studentId] });
  refresh(studentId);
  return {
    ok:
      p.method === "cheque"
        ? `Receipt #${receipt.receipt_no}: cheque for ${rupees(p.amount)} recorded. Mark it cleared once the bank credits it.`
        : `Receipt #${receipt.receipt_no}: ${rupees(p.amount)} received ✓`,
  };
}

/** Cheque cleared or bounced (or back to pending). A bounced cheque puts its fees back as unpaid. */
export async function setChequeStatus(receiptId: string, status: "pending" | "cleared" | "bounced") {
  const { staff } = await requireAdmin();
  const db = createAdminClient();
  const { data: r } = await db
    .from("fee_receipts")
    .update({ cheque_status: status, cheque_status_at: new Date().toISOString() })
    .eq("id", receiptId)
    .eq("method", "cheque")
    .select("student_id, receipt_no, amount, reference, fee_payments(due_id)")
    .single();
  if (!r) return;
  await refreshPaid(db, (r.fee_payments as { due_id: string }[]).map((x) => x.due_id));
  await syncCases(db, { studentIds: [r.student_id] });
  const word = status === "cleared" ? "cleared ✓" : status === "bounced" ? "BOUNCED — the fees are unpaid again" : "back to not cleared";
  await addNote(db, r.student_id, { kind: "payment", remark: `Cheque ${r.reference ?? ""} for ${rupees(r.amount)} (receipt #${r.receipt_no}) ${word}.`, created_by: staff.id });
  refresh(r.student_id);
}

/** Deletes a receipt entered by mistake; its fees become unpaid again. */
export async function deleteReceipt(receiptId: string) {
  const { staff } = await requireAdmin();
  const db = createAdminClient();
  const { data: r } = await db.from("fee_receipts").select("student_id, receipt_no, amount, fee_payments(due_id)").eq("id", receiptId).single();
  if (!r) return;
  await db.from("fee_receipts").delete().eq("id", receiptId);
  await refreshPaid(db, (r.fee_payments as { due_id: string }[]).map((x) => x.due_id));
  await syncCases(db, { studentIds: [r.student_id] });
  await addNote(db, r.student_id, { kind: "payment", remark: `Receipt #${r.receipt_no} (${rupees(r.amount)}) deleted.`, created_by: staff.id });
  refresh(r.student_id);
}

// ---------- Dues ----------

export async function setWaived(dueId: string, waived: boolean) {
  const { staff } = await requireAdmin();
  const db = createAdminClient();
  const { data } = await db.from("fee_dues").update({ waived }).eq("id", dueId).select("student_id, label, amount").single();
  if (!data) return;
  await addNote(db, data.student_id, { kind: "system", remark: `${data.label} (${rupees(data.amount)}) ${waived ? "waived" : "no longer waived"}.`, created_by: staff.id });
  await syncCases(db, { studentIds: [data.student_id] });
  refresh(data.student_id);
}

/** An extra charge for one student (admission fee, books, a month from before the fee started…). */
export async function addCharge(studentId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = z
    .object({ label: z.string().trim().min(1, "Say what the charge is for").max(80), amount: positive, due_date: isoDate, batch_id: z.string().uuid().optional().or(z.literal("")) })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const db = createAdminClient();
  const { error } = await db.from("fee_dues").insert({
    student_id: studentId,
    batch_id: parsed.data.batch_id || null,
    period_key: `x:${crypto.randomUUID()}`,
    label: parsed.data.label,
    amount: parsed.data.amount,
    due_date: parsed.data.due_date,
  });
  if (error) return { error: error.message };
  await syncCases(db, { studentIds: [studentId] });
  refresh(studentId);
  return { ok: `Added ${parsed.data.label} (${rupees(parsed.data.amount)}).` };
}

/** Deletes a charge added by hand that no receipt has gone towards. */
export async function deleteCharge(dueId: string) {
  await requireAdmin();
  const db = createAdminClient();
  const { count } = await db.from("fee_payments").select("id", { count: "exact", head: true }).eq("due_id", dueId);
  if (count) return;
  const { data } = await db.from("fee_dues").delete().eq("id", dueId).like("period_key", "x:%").select("student_id").maybeSingle();
  if (data) await syncCases(db, { studentIds: [data.student_id] });
  refresh(data?.student_id);
}

// ---------- Follow-ups ----------

/** A follow-up note: what the parent said, promised date, next follow-up. Opens a case if none is open. */
export async function addFollowup(studentId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { staff } = await requireAdmin();
  const parsed = z
    .object({
      kind: z.enum(["call", "whatsapp", "in_person"]),
      spoke_with: text(40),
      outcome: z.enum(["promised", "more_time", "not_reachable", "dispute", "other"]),
      promised_date: optDate,
      promised_amount: z.preprocess((v) => (v === "" || v == null ? null : v), money.nullable()),
      next_followup_date: optDate,
      remark: text(500),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const n = parsed.data;
  const today = todayIST();
  if (n.outcome === "promised" && !n.promised_date) return { error: "Enter the date the parent promised to pay by." };
  if (n.promised_date && n.promised_date < today) return { error: "The promised date is in the past." };
  if (n.next_followup_date && n.next_followup_date < today) return { error: "The next follow-up date is in the past." };
  if (!n.remark && n.outcome === "other") return { error: "Write what was said." };

  const db = createAdminClient();
  let { data: open } = await db.from("fee_cases").select("id").eq("student_id", studentId).eq("status", "open").maybeSingle();
  if (!open) {
    const res = await db.from("fee_cases").insert({ student_id: studentId, opened_by: staff.id }).select("id").single();
    if (res.error) return { error: res.error.message };
    open = res.data;
  }
  const { error } = await db.from("fee_followups").insert({
    case_id: open!.id,
    student_id: studentId,
    kind: n.kind,
    spoke_with: n.spoke_with,
    outcome: n.outcome,
    promised_date: n.promised_date,
    promised_amount: n.promised_amount,
    next_followup_date: n.next_followup_date,
    remark: n.remark,
    created_by: staff.id,
  });
  if (error) return { error: error.message };
  refresh(studentId);
  return { ok: "Follow-up saved." };
}

/** Closes a case by hand (e.g. written off, settled outside the app). It won't reopen for the same dues. */
export async function closeCase(caseId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { staff } = await requireAdmin();
  const reason = formData.get("reason") === "left" ? "left" : "manual";
  const note = String(formData.get("note") ?? "").trim().slice(0, 300);
  if (!note) return { error: "Write why the case is being closed." };
  const db = createAdminClient();
  const { data } = await db
    .from("fee_cases")
    .update({ status: "closed", closed_at: new Date().toISOString(), closed_reason: reason, closed_by: staff.id, closing_note: note })
    .eq("id", caseId)
    .eq("status", "open")
    .select("student_id")
    .single();
  if (!data) return { error: "This case is already closed." };
  await db.from("fee_followups").insert({ case_id: caseId, student_id: data.student_id, kind: "system", remark: `Case closed by hand: ${note}`, created_by: staff.id });
  refresh(data.student_id);
  return { ok: "Case closed." };
}

// ---------- Reminders ----------

/** Sends a WhatsApp fee reminder to the parents of the given dues' students (one message per student). */
export async function sendFeeReminders(dueIds: string[], _prev: ActionState): Promise<ActionState> {
  const { staff } = await requireAdmin();
  const db = createAdminClient();
  const blocked = await whatsappBlocked(db);
  if (blocked) return { error: blocked };
  if (dueIds.length === 0) return { error: "No unpaid fees to remind about." };

  const dues: (Due & { students: { id: string; name: string; parent_phone: string } })[] = [];
  for (let i = 0; i < dueIds.length; i += 200) {
    const { data } = await db.from("fee_dues").select(DUE_SELECT).in("id", dueIds.slice(i, i + 200)).eq("waived", false);
    dues.push(...((data ?? []) as unknown as typeof dues));
  }
  const unpaid = dues.filter((d) => openOf(d) > 0);
  const students = new Set(unpaid.map((d) => d.student_id));
  try {
    const queued = await queueFeeReminders(db, unpaid, staff.id);
    if (queued > 0) await sendNowFor(db, [...students]);
    refresh(students.size === 1 ? [...students][0] : undefined);
    revalidatePath("/admin/alerts");
    const already = students.size - queued;
    if (queued === 0) return { error: students.size ? "Already reminded today. A family gets at most one fee reminder a day." : "Nothing is left to pay." };
    return { ok: `Fee reminder ${queued === 1 ? "sent" : `queued for ${queued} families`}${already > 0 ? ` (${already} already reminded today)` : ""}.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function saveFeeSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = z
    .object({
      fee_remind_days_before: z.coerce.number().int().min(0).max(30, "Days before must be 0–30"),
      fee_remind_overdue_days: z.coerce.number().int().min(0).max(60, "Days after must be 0–60"),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const on = formData.get("fee_auto_reminders") === "on";
  const { error } = await createAdminClient().from("app_settings").update({ fee_auto_reminders: on, ...parsed.data }).eq("id", 1);
  if (error) return { error: error.message };
  refresh();
  return { ok: on ? "Saved. Automatic fee reminders are ON." : "Saved. Automatic fee reminders are OFF." };
}

// ---------- Accounts ----------

const AccountSchema = z.object({
  name: z.string().trim().min(2, "Give the account a name").max(60),
  kind: z.enum(["bank", "upi", "cash", "other"]),
  details: text(120),
});

export async function saveAccount(id: string | null, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = AccountSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const db = createAdminClient();
  const { error } = id ? await db.from("payment_accounts").update(parsed.data).eq("id", id) : await db.from("payment_accounts").insert(parsed.data);
  if (error) return { error: error.code === "23505" ? "An account with this name already exists." : error.message };
  refresh();
  return { ok: id ? "Saved." : `Added ${parsed.data.name}.` };
}

export async function setAccountActive(id: string, active: boolean) {
  await requireAdmin();
  await createAdminClient().from("payment_accounts").update({ active }).eq("id", id);
  refresh();
}

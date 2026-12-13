"use client";

import { useActionState, useMemo, useState } from "react";
import { ui, type ActionState } from "@/components/ui";
import { DateInput } from "@/components/date-input";
import {
  addCharge,
  addFollowup,
  closeCase,
  receivePayment,
  saveAccount,
  saveBatchDefault,
  saveBatchStudentFees,
  saveFeeSettings,
  saveStudentFee,
  sendFeeReminders,
} from "./actions";
import { METHOD_LABEL } from "./labels";

function Feedback({ state }: { state: ActionState }) {
  return (
    <>
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
    </>
  );
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// ---------- Batch default ----------

export function BatchDefaultForm({ batchId, initial }: { batchId: string; initial: { monthly_amount: number; due_day: number; start_month: string } | null }) {
  const [state, action, pending] = useActionState(saveBatchDefault.bind(null, batchId), undefined);
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className={ui.label}>Default fee per month (₹)</label>
          <input className={ui.input} name="monthly_amount" inputMode="decimal" required defaultValue={initial?.monthly_amount ?? ""} placeholder="2500" />
        </div>
        <div>
          <label className={ui.label}>Default due day</label>
          <input className={ui.input} name="due_day" type="number" min={1} max={28} required defaultValue={initial?.due_day ?? 10} />
        </div>
        <div>
          <label className={ui.label}>Charge from month</label>
          <input className={ui.input} name="start_month" type="month" required defaultValue={(initial?.start_month ?? today()).slice(0, 7)} />
        </div>
      </div>
      {initial && (
        <label className="flex items-center gap-2 text-sm text-zinc-800 dark:text-zinc-200">
          <input type="checkbox" name="apply_all" className="h-4 w-4" />
          Also change every student in this batch to this amount and due day (overwrites their own fee)
        </label>
      )}
      <p className={ui.muted}>Students without a fee of their own get this one. Change any student&apos;s fee below.</p>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Save default"}</button>
    </form>
  );
}

// ---------- Every student's fee in a batch ----------

export type FeeRowValues = {
  student_id: string;
  name: string;
  roll_no: string;
  fee: { monthly_amount: number; due_day: number; start_month: string; end_month: string | null; active: boolean } | null;
};

export function BatchStudentFeesForm({ batchId, rows, fallback }: { batchId: string; rows: FeeRowValues[]; fallback: { due_day: number; start_month: string } }) {
  const [state, action, pending] = useActionState(saveBatchStudentFees.bind(null, batchId), undefined);
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <div className="overflow-x-auto">
        <table className={ui.table}>
          <thead>
            <tr>
              <th className={ui.th}>Student</th>
              <th className={ui.th}>Fee / month (₹)</th>
              <th className={ui.th}>Due day</th>
              <th className={ui.th}>From</th>
              <th className={ui.th}>Until (optional)</th>
              <th className={ui.th}>Charging</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.student_id}>
                <td className={ui.td}>
                  <input type="hidden" name="sid" value={r.student_id} />
                  <input type="hidden" name={`name_${r.student_id}`} value={r.name} />
                  <span className="font-semibold">{r.name}</span>
                  <span className={`${ui.muted} block text-xs`}>#{r.roll_no}</span>
                </td>
                <td className={ui.td}>
                  <input className={`${ui.input} w-28`} name={`monthly_amount_${r.student_id}`} inputMode="decimal" defaultValue={r.fee?.monthly_amount ?? ""} placeholder="No fee" aria-label={`Fee for ${r.name}`} />
                </td>
                <td className={ui.td}>
                  <input className={`${ui.input} w-20`} name={`due_day_${r.student_id}`} type="number" min={1} max={28} defaultValue={r.fee?.due_day ?? fallback.due_day} aria-label={`Due day for ${r.name}`} />
                </td>
                <td className={ui.td}>
                  <input className={`${ui.input} w-40`} name={`start_month_${r.student_id}`} type="month" defaultValue={(r.fee?.start_month ?? fallback.start_month).slice(0, 7)} aria-label={`First month for ${r.name}`} />
                </td>
                <td className={ui.td}>
                  <input className={`${ui.input} w-40`} name={`end_month_${r.student_id}`} type="month" defaultValue={r.fee?.end_month?.slice(0, 7) ?? ""} aria-label={`Last month for ${r.name}`} />
                </td>
                <td className={ui.td}>
                  <input type="checkbox" className="h-4 w-4" name={`active_${r.student_id}`} defaultChecked={r.fee?.active ?? true} aria-label={`Charging ${r.name}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={ui.muted}>
        Leave the fee empty for a student who pays nothing in this batch. Untick “Charging” to stop monthly dues (e.g. a long break).
        A change applies to unpaid dues from this month on; past months keep their amount.
      </p>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Save all"}</button>
    </form>
  );
}

// ---------- One student's fee in one batch ----------

export function StudentFeeForm({
  studentId,
  batchId,
  initial,
  fallback,
}: {
  studentId: string;
  batchId: string;
  initial: (NonNullable<FeeRowValues["fee"]> & { note?: string | null }) | null;
  fallback: { monthly_amount: number | null; due_day: number };
}) {
  const [state, action, pending] = useActionState(saveStudentFee.bind(null, studentId, batchId), undefined);
  return (
    <form action={action} className="space-y-2">
      <Feedback state={state} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-6">
        <div>
          <label className={ui.label}>Fee / month (₹)</label>
          <input className={ui.input} name="monthly_amount" inputMode="decimal" required defaultValue={initial?.monthly_amount ?? fallback.monthly_amount ?? ""} />
        </div>
        <div>
          <label className={ui.label}>Due day</label>
          <input className={ui.input} name="due_day" type="number" min={1} max={28} required defaultValue={initial?.due_day ?? fallback.due_day} />
        </div>
        <div>
          <label className={ui.label}>From</label>
          <input className={ui.input} name="start_month" type="month" required defaultValue={(initial?.start_month ?? today()).slice(0, 7)} />
        </div>
        <div>
          <label className={ui.label}>Until</label>
          <input className={ui.input} name="end_month" type="month" defaultValue={initial?.end_month?.slice(0, 7) ?? ""} />
        </div>
        <div className="col-span-2">
          <label className={ui.label}>Note</label>
          <input className={ui.input} name="note" defaultValue={initial?.note ?? ""} placeholder="e.g. sibling discount" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={initial?.active ?? true} className="h-4 w-4" />
          Charging monthly
        </label>
        <button className={ui.buttonSecondary} disabled={pending}>{pending ? "Saving…" : initial ? "Save" : "Start charging"}</button>
      </div>
    </form>
  );
}

// ---------- Receive payment ----------

export type OpenDue = { id: string; label: string; due_date: string; open: number; overdue: boolean; soon: boolean };
export type AccountOption = { id: string; name: string; kind: string };

export function ReceivePaymentForm({ studentId, dues, accounts }: { studentId: string; dues: OpenDue[]; accounts: AccountOption[] }) {
  const [state, action, pending] = useActionState(receivePayment.bind(null, studentId), undefined);
  const [picked, setPicked] = useState<Set<string>>(() => {
    const due = dues.filter((d) => d.overdue || d.soon);
    return new Set((due.length ? due : dues.slice(0, 1)).map((d) => d.id));
  });
  const [method, setMethod] = useState("cash");
  const [amount, setAmount] = useState<string | null>(null);
  const pickedTotal = useMemo(() => dues.filter((d) => picked.has(d.id)).reduce((s, d) => s + d.open, 0), [dues, picked]);
  const suggested = accounts.filter((a) => (method === "cash" ? a.kind === "cash" : method === "upi" ? a.kind === "upi" || a.kind === "bank" : a.kind === "bank"));
  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  if (dues.length === 0) return <p className={ui.muted}>Nothing is waiting to be paid. Add a charge below for anything extra.</p>;

  return (
    <form action={action} className="space-y-4">
      <Feedback state={state} />
      <fieldset>
        <legend className={ui.label}>For which fees? (paid oldest first)</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {dues.map((d) => (
            <label key={d.id} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800">
              <input type="checkbox" name="due_id" value={d.id} checked={picked.has(d.id)} onChange={() => toggle(d.id)} className="h-4 w-4" />
              <span className={d.overdue ? "font-semibold text-red-700 dark:text-red-400" : ""}>{d.label}</span>
              <span className={`${ui.muted} ml-auto text-xs tabular-nums`}>{inr(d.open)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-4">
        <div>
          <label className={ui.label}>Amount received (₹)</label>
          <input className={ui.input} name="amount" inputMode="decimal" required value={amount ?? String(pickedTotal)} onChange={(e) => setAmount(e.target.value)} />
          {amount !== null && Number(amount) !== pickedTotal && (
            <button type="button" className="mt-1 text-xs underline" onClick={() => setAmount(null)}>Use {inr(pickedTotal)} (ticked fees)</button>
          )}
        </div>
        <div>
          <label className={ui.label}>Received on</label>
          <DateInput name="paid_on" defaultValue={today()} max={today()} required />
        </div>
        <div>
          <label className={ui.label}>Mode</label>
          <select className={ui.input} name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
            {Object.entries(METHOD_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={ui.label}>Into account</label>
          <select className={ui.input} name="account_id" defaultValue="" key={method} required={accounts.length > 0}>
            <option value="" disabled>{accounts.length ? "Choose…" : "No accounts set up"}</option>
            {suggested.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
            {suggested.length > 0 && suggested.length < accounts.length && <option disabled>──────────</option>}
            {accounts
              .filter((a) => !suggested.includes(a))
              .map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
          </select>
        </div>
        {method !== "cash" && (
          <div>
            <label className={ui.label}>{method === "cheque" ? "Cheque number" : method === "upi" || method === "bank" ? "UTR / transaction ID" : "Reference"}</label>
            <input className={ui.input} name="reference" required={method === "cheque" || method === "upi" || method === "bank"} />
          </div>
        )}
        {method === "cheque" && (
          <>
            <div>
              <label className={ui.label}>Cheque bank</label>
              <input className={ui.input} name="cheque_bank" placeholder="e.g. SBI" />
            </div>
            <div>
              <label className={ui.label}>Cheque date</label>
              <DateInput name="cheque_date" />
            </div>
          </>
        )}
        <div className={method === "cash" ? "sm:col-span-3" : method === "cheque" ? "" : "sm:col-span-2"}>
          <label className={ui.label}>Note</label>
          <input className={ui.input} name="note" placeholder={method === "cash" ? "Receipt book no., who brought it…" : "Optional"} />
        </div>
      </div>
      {method === "cheque" && <p className={ui.muted}>The fees stay unpaid until you mark the cheque cleared (Receipts, below).</p>}
      <button className={ui.buttonAccent} disabled={pending || picked.size === 0}>{pending ? "Saving…" : "Save receipt"}</button>
    </form>
  );
}

// ---------- Follow-up ----------

export function FollowupForm({ studentId, compact = false }: { studentId: string; compact?: boolean }) {
  const [state, action, pending] = useActionState(addFollowup.bind(null, studentId), undefined);
  const [outcome, setOutcome] = useState("promised");
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <div className={`grid gap-3 ${compact ? "sm:grid-cols-3" : "sm:grid-cols-4"}`}>
        <div>
          <label className={ui.label}>How</label>
          <select className={ui.input} name="kind" defaultValue="call">
            <option value="call">Phone call</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="in_person">In person</option>
          </select>
        </div>
        <div>
          <label className={ui.label}>Spoke with</label>
          <select className={ui.input} name="spoke_with" defaultValue="Father">
            {["Father", "Mother", "Guardian", "Student", "Nobody"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={ui.label}>What they said</label>
          <select className={ui.input} name="outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="promised">Promised to pay</option>
            <option value="more_time">Asked for more time</option>
            <option value="not_reachable">Not reachable</option>
            <option value="dispute">Disputes the fee</option>
            <option value="other">Other</option>
          </select>
        </div>
        {(outcome === "promised" || outcome === "more_time") && (
          <>
            <div>
              <label className={ui.label}>Will pay by</label>
              <DateInput name="promised_date" min={today()} required={outcome === "promised"} />
            </div>
            <div>
              <label className={ui.label}>Amount promised (₹)</label>
              <input className={ui.input} name="promised_amount" inputMode="decimal" placeholder="Full amount" />
            </div>
          </>
        )}
        <div>
          <label className={ui.label}>Next follow-up</label>
          <DateInput name="next_followup_date" min={today()} />
        </div>
        <div className={compact ? "sm:col-span-3" : "sm:col-span-4"}>
          <label className={ui.label}>Remarks</label>
          <textarea className={ui.input} name="remark" rows={2} placeholder="What exactly was said" />
        </div>
      </div>
      <p className={ui.muted}>With a promised date and no follow-up date, the case comes back to the list if the date passes unpaid.</p>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Save follow-up"}</button>
    </form>
  );
}

export function CloseCaseForm({ caseId }: { caseId: string }) {
  const [state, action, pending] = useActionState(closeCase.bind(null, caseId), undefined);
  return (
    <form action={action} className="space-y-2">
      <Feedback state={state} />
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className={ui.label}>Reason</label>
          <select className={ui.input} name="reason" defaultValue="manual">
            <option value="manual">Settled / written off</option>
            <option value="left">Student left</option>
          </select>
        </div>
        <div className="min-w-60 flex-1">
          <label className={ui.label}>Note</label>
          <input className={ui.input} name="note" required placeholder="Why it's being closed" />
        </div>
        <button className={ui.buttonSecondary} disabled={pending}>{pending ? "Closing…" : "Close case"}</button>
      </div>
      <p className={ui.muted}>Cases close by themselves once the overdue fees are received or waived.</p>
    </form>
  );
}

// ---------- Reminders ----------

export function RemindButton({ dueIds, label, secondary = true }: { dueIds: string[]; label: string; secondary?: boolean }) {
  const [state, action, pending] = useActionState(sendFeeReminders.bind(null, dueIds), undefined);
  return (
    <form action={action} className="space-y-2">
      <button className={secondary ? "text-sm font-semibold text-blue-700 underline disabled:opacity-50 dark:text-blue-300" : ui.buttonAccent} disabled={pending || dueIds.length === 0}>
        {pending ? "Sending…" : label}
      </button>
      {state?.error && <p className="max-w-xs text-xs text-red-700 dark:text-red-300">{state.error}</p>}
      {state?.ok && <p className="max-w-xs text-xs text-green-700 dark:text-green-300">{state.ok}</p>}
    </form>
  );
}

// ---------- Extra charge ----------

export function ChargeForm({ studentId, batches }: { studentId: string; batches: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(addCharge.bind(null, studentId), undefined);
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <div className="grid gap-2 sm:grid-cols-4">
        <div className="sm:col-span-2">
          <label className={ui.label}>For</label>
          <input className={ui.input} name="label" required placeholder="Admission fee, books, Nov 2026 fee…" />
        </div>
        <div>
          <label className={ui.label}>Amount (₹)</label>
          <input className={ui.input} name="amount" inputMode="decimal" required />
        </div>
        <div>
          <label className={ui.label}>Due date</label>
          <DateInput name="due_date" defaultValue={today()} required />
        </div>
        <div className="sm:col-span-2">
          <label className={ui.label}>Batch (optional)</label>
          <select className={ui.input} name="batch_id" defaultValue="">
            <option value="">—</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
      </div>
      <button className={ui.buttonSecondary} disabled={pending}>{pending ? "Adding…" : "Add charge"}</button>
    </form>
  );
}

// ---------- Settings and accounts ----------

export function FeeSettingsForm({ on, before, after }: { on: boolean; before: number; after: number }) {
  const [state, action, pending] = useActionState(saveFeeSettings, undefined);
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <label className="flex items-center gap-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
        <input type="checkbox" name="fee_auto_reminders" defaultChecked={on} className="h-4 w-4" />
        Send fee reminders to parents automatically on WhatsApp
      </label>
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <div className="w-32">
          <label className={ui.label}>Days before</label>
          <input className={ui.input} name="fee_remind_days_before" type="number" min={0} max={30} defaultValue={before} />
        </div>
        <span className="pb-3 text-zinc-600 dark:text-zinc-400">+ on the due date +</span>
        <div className="w-32">
          <label className={ui.label}>Days after (if unpaid)</label>
          <input className={ui.input} name="fee_remind_overdue_days" type="number" min={0} max={60} defaultValue={after} />
        </div>
      </div>
      <p className={ui.muted}>0 turns that reminder off. A family gets at most one fee reminder a day, manual ones included.</p>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}

export function AccountForm({ id = null, initial }: { id?: string | null; initial?: { name: string; kind: string; details: string | null } }) {
  const [state, action, pending] = useActionState(saveAccount.bind(null, id), undefined);
  return (
    <form action={action} className="space-y-2">
      <Feedback state={state} />
      <div className="grid gap-2 sm:grid-cols-[1fr_10rem_1fr_auto] sm:items-end">
        <div>
          <label className={ui.label}>Name</label>
          <input className={ui.input} name="name" required defaultValue={initial?.name ?? ""} placeholder="HDFC current ••4521" />
        </div>
        <div>
          <label className={ui.label}>Type</label>
          <select className={ui.input} name="kind" defaultValue={initial?.kind ?? "bank"}>
            <option value="bank">Bank account</option>
            <option value="upi">UPI ID</option>
            <option value="cash">Cash desk</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div>
          <label className={ui.label}>Details</label>
          <input className={ui.input} name="details" defaultValue={initial?.details ?? ""} placeholder="A/c no., IFSC or UPI ID" />
        </div>
        <button className={id ? ui.buttonSecondary : ui.button} disabled={pending}>{pending ? "Saving…" : id ? "Save" : "Add account"}</button>
      </div>
    </form>
  );
}

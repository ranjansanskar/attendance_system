"use client";

import { useActionState, useState } from "react";
import { ui, type ActionState } from "@/components/ui";
import { DateInput } from "@/components/date-input";
import { addCharge, recordPayment, saveFeePlan, saveFeeSettings, saveOverride, sendFeeReminders } from "./actions";

function Feedback({ state }: { state: ActionState }) {
  return (
    <>
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
    </>
  );
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

// ---------- Fee plan ----------

export type PlanValues = {
  mode: "monthly" | "installments";
  monthly_amount: number | null;
  due_day: number | null;
  start_month: string | null; // YYYY-MM-DD
  installments: { id: string; label: string; amount: number; due_date: string }[];
};

type Row = { id: string; label: string; amount: string; due_date: string };

export function PlanForm({ batchId, initial }: { batchId: string; initial: PlanValues | null }) {
  const [state, action, pending] = useActionState(saveFeePlan.bind(null, batchId), undefined);
  const [mode, setMode] = useState<PlanValues["mode"]>(initial?.mode ?? "monthly");
  const [rows, setRows] = useState<Row[]>(() =>
    initial?.installments.length
      ? initial.installments.map((i) => ({ id: i.id, label: i.label, amount: String(i.amount), due_date: i.due_date }))
      : [{ id: "", label: "Installment 1", amount: "", due_date: "" }],
  );
  const set = (i: number, patch: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const total = rows.reduce((s, r) => s + (Number(r.amount.replace(/[₹,\s]/g, "")) || 0), 0);

  return (
    <form action={action} className="space-y-4">
      <Feedback state={state} />
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className={ui.label}>How is this batch charged?</legend>
        {(["monthly", "installments"] as const).map((m) => (
          <label key={m} className="flex items-center gap-2 font-medium text-zinc-900 dark:text-zinc-100">
            <input type="radio" name="mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="h-4 w-4" />
            {m === "monthly" ? "Monthly fee" : "Installments (course fee in parts)"}
          </label>
        ))}
      </fieldset>

      {mode === "monthly" ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className={ui.label}>Fee per month (₹)</label>
            <input className={ui.input} name="monthly_amount" inputMode="decimal" required defaultValue={initial?.monthly_amount ?? ""} placeholder="2500" />
          </div>
          <div>
            <label className={ui.label}>Due on day of month</label>
            <input className={ui.input} name="due_day" type="number" min={1} max={28} required defaultValue={initial?.due_day ?? 10} />
          </div>
          <div>
            <label className={ui.label}>Charge from month</label>
            <input className={ui.input} name="start_month" type="month" required defaultValue={(initial?.start_month ?? today()).slice(0, 7)} />
          </div>
          <p className={`${ui.muted} sm:col-span-3`}>
            Students added to the batch later are charged from the month they join. Changing the fee updates unpaid dues from
            today on; past months keep their amount.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          <input type="hidden" name="installments" value={JSON.stringify(rows.map((r) => ({ ...r, amount: r.amount || "0" })))} />
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_7rem_10rem_auto] items-end gap-2">
              <div>
                {i === 0 && <label className={ui.label}>Name</label>}
                <input className={ui.input} value={r.label} onChange={(e) => set(i, { label: e.target.value })} required aria-label="Installment name" />
              </div>
              <div>
                {i === 0 && <label className={ui.label}>Amount (₹)</label>}
                <input className={ui.input} value={r.amount} inputMode="decimal" onChange={(e) => set(i, { amount: e.target.value })} required aria-label="Amount" />
              </div>
              <div>
                {i === 0 && <label className={ui.label}>Due date</label>}
                <DateInput value={r.due_date} onChange={(e) => set(i, { due_date: e.target.value })} required aria-label="Due date" />
              </div>
              <button
                type="button"
                className="min-h-11 px-2 text-sm text-red-600 underline disabled:opacity-30 dark:text-red-400"
                disabled={rows.length === 1}
                onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
              >
                Remove
              </button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={ui.buttonSecondary}
              onClick={() => setRows((rs) => [...rs, { id: "", label: `Installment ${rs.length + 1}`, amount: "", due_date: "" }])}
            >
              + Add installment
            </button>
            <span className={ui.muted}>Course total: ₹{total.toLocaleString("en-IN")}</span>
          </div>
          <p className={ui.muted}>Every student in the batch owes every installment, whenever they joined (waive one if needed).</p>
        </div>
      )}
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Save fee plan"}</button>
    </form>
  );
}

// ---------- Payment ----------

export function PaymentForm({ dueId, balance }: { dueId: string; balance: number }) {
  const [state, action, pending] = useActionState(recordPayment.bind(null, dueId), undefined);
  return (
    <form action={action} className="mt-2 space-y-2">
      <Feedback state={state} />
      <div className="grid gap-2 sm:grid-cols-4">
        <div>
          <label className={ui.label}>Amount (₹)</label>
          <input className={ui.input} name="amount" inputMode="decimal" defaultValue={balance} required />
        </div>
        <div>
          <label className={ui.label}>Paid on</label>
          <DateInput name="paid_on" defaultValue={today()} max={today()} required />
        </div>
        <div>
          <label className={ui.label}>Mode</label>
          <select className={ui.input} name="method" defaultValue="cash">
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="bank">Bank transfer</option>
            <option value="cheque">Cheque</option>
            <option value="other">Other</option>
          </select>
        </div>
        <div>
          <label className={ui.label}>Receipt / ref no.</label>
          <input className={ui.input} name="reference" placeholder="Optional" />
        </div>
      </div>
      <button className={ui.buttonAccent} disabled={pending}>{pending ? "Saving…" : "Save payment"}</button>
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

// ---------- Student: custom fee and extra charge ----------

export function OverrideForm({ studentId, batchId, amount, note, mode }: { studentId: string; batchId: string; amount: number | null; note: string | null; mode: "monthly" | "installments" }) {
  const [state, action, pending] = useActionState(saveOverride.bind(null, studentId, batchId), undefined);
  return (
    <form action={action} className="space-y-2">
      <Feedback state={state} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-36">
          <label className={ui.label}>{mode === "monthly" ? "Custom fee / month" : "Custom course total"}</label>
          <input className={ui.input} name="amount" inputMode="decimal" defaultValue={amount ?? ""} placeholder="Batch fee" />
        </div>
        <div className="min-w-40 flex-1">
          <label className={ui.label}>Reason</label>
          <input className={ui.input} name="note" defaultValue={note ?? ""} placeholder="e.g. sibling discount" />
        </div>
        <button className={ui.buttonSecondary} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
      </div>
      <p className={ui.muted}>Leave empty to use the batch fee. Updates every unpaid due of this batch.</p>
    </form>
  );
}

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

// ---------- Settings ----------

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

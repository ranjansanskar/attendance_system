"use client";

import { useActionState, useState } from "react";
import { DateInput } from "@/components/date-input";
import { SearchSelect } from "@/components/search-select";
import { ui, type ActionState } from "@/components/ui";

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/** An upcoming class of the batch that can be moved. */
export type UpcomingClass = { date: string; label: string; start: string; end: string };

/** Reschedule one class, or add an extra class, for a batch. */
export function ClassChangeForm({
  reschedule,
  addExtra,
  upcoming,
  defaultDate,
}: {
  reschedule: Action;
  addExtra: Action;
  upcoming: UpcomingClass[];
  defaultDate: string;
}) {
  const [tab, setTab] = useState<"move" | "extra">("move");
  const tabCls = (on: boolean) =>
    `min-h-11 rounded-xl px-4 text-sm font-semibold transition ${
      on ? "bg-blue-900 text-white dark:bg-blue-500" : "text-zinc-700 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
    }`;
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="What to do" className="inline-flex gap-1 rounded-2xl bg-zinc-100 p-1 dark:bg-zinc-800/60">
        <button type="button" role="tab" aria-selected={tab === "move"} className={tabCls(tab === "move")} onClick={() => setTab("move")}>
          Reschedule a class
        </button>
        <button type="button" role="tab" aria-selected={tab === "extra"} className={tabCls(tab === "extra")} onClick={() => setTab("extra")}>
          Add an extra class
        </button>
      </div>
      {tab === "move" ? <MoveForm action={reschedule} upcoming={upcoming} defaultDate={defaultDate} /> : <ExtraForm action={addExtra} defaultDate={defaultDate} />}
    </div>
  );
}

function MoveForm({ action, upcoming, defaultDate }: { action: Action; upcoming: UpcomingClass[]; defaultDate: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [from, setFrom] = useState(upcoming[0]?.date ?? "");
  const chosen = upcoming.find((u) => u.date === from);
  if (upcoming.length === 0) return <p className={ui.muted}>No upcoming classes in the next 8 weeks to reschedule.</p>;
  return (
    <form action={formAction} className="space-y-3">
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={ui.label}>Class to move</label>
          <SearchSelect
            name="from_date"
            required
            value={from}
            onChange={setFrom}
            options={upcoming.map((u) => ({ value: u.date, label: u.label }))}
          />
        </div>
        <div>
          <label className={ui.label}>New date</label>
          <DateInput name="to_date" defaultValue={defaultDate} min={defaultDate} required />
        </div>
        {/* key: reset the times to the chosen class's timing when a different class is picked */}
        <div key={`s-${from}`}>
          <label className={ui.label}>New start time</label>
          <input className={ui.input} type="time" name="start_time" defaultValue={chosen?.start ?? ""} required />
        </div>
        <div key={`e-${from}`}>
          <label className={ui.label}>New end time</label>
          <input className={ui.input} type="time" name="end_time" defaultValue={chosen?.end ?? ""} required />
        </div>
      </div>
      <div>
        <label className={ui.label}>Reason (optional)</label>
        <input className={ui.input} name="note" placeholder="Teacher on leave / exam day" maxLength={200} />
      </div>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Reschedule class"}</button>
      <p className={ui.muted}>
        To change only the time, keep the same date. The old date is marked “moved”, so no attendance is taken and no
        absent alerts go out for it. Check-in, the kiosk and absent alerts follow the new date and time.
      </p>
    </form>
  );
}

function ExtraForm({ action, defaultDate }: { action: Action; defaultDate: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-3">
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className={ui.label}>Date</label>
          <DateInput name="date" defaultValue={defaultDate} min={defaultDate} required />
        </div>
        <div>
          <label className={ui.label}>Start time</label>
          <input className={ui.input} type="time" name="start_time" required />
        </div>
        <div>
          <label className={ui.label}>End time</label>
          <input className={ui.input} type="time" name="end_time" required />
        </div>
      </div>
      <div>
        <label className={ui.label}>Note (optional)</label>
        <input className={ui.input} name="note" placeholder="Revision before exam" maxLength={200} />
      </div>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Add extra class"}</button>
      <p className={ui.muted}>
        For a day this batch doesn&apos;t normally meet. It works like any class of the batch: students check in, absentees
        are marked and alerted, and it counts in the attendance %.
      </p>
    </form>
  );
}

/** "Undo" next to a rescheduled or extra class. */
export function UndoClassChange({ action, label }: { action: (prev: ActionState) => Promise<ActionState>; label: string }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form
      action={formAction}
      className="inline"
      onSubmit={(e) => {
        if (!confirm(`${label}?`)) e.preventDefault();
      }}
    >
      <button className="text-sm font-semibold text-blue-700 underline underline-offset-2 disabled:opacity-50 dark:text-blue-400" disabled={pending}>
        {pending ? "Undoing…" : label}
      </button>
      {state?.error && <span className="ml-2 text-sm text-red-700 dark:text-red-400">{state.error}</span>}
    </form>
  );
}

"use client";

import { useActionState, useState } from "react";
import { ui, type ActionState } from "@/components/ui";
import { WEEKDAYS } from "@/lib/time";
import type { Schedule } from "@/lib/schedule";

export type BatchValues = {
  name: string;
  subject: string | null;
  schedule: Schedule;
  late_after_min: number;
  absent_after_min: number;
  drop_in?: boolean;
  centre_id?: string | null;
};

const EMPTY: BatchValues = {
  name: "",
  subject: "",
  schedule: [{ days: [1, 2, 3, 4, 5, 6], start_time: "16:00", end_time: "17:00" }],
  late_after_min: 10,
  absent_after_min: 20,
};

export function BatchForm({
  action,
  initial = EMPTY,
  submitLabel,
  centres = null,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  initial?: BatchValues;
  submitLabel: string;
  /** null = centres not set up yet (no centre field). */
  centres?: { id: string; name: string }[] | null;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const [rules, setRules] = useState<Schedule>(() =>
    initial.schedule.map((r) => ({ ...r, start_time: r.start_time.slice(0, 5), end_time: r.end_time.slice(0, 5) })),
  );

  const update = (i: number, patch: Partial<Schedule[number]>) =>
    setRules((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const toggleDay = (i: number, day: number) =>
    setRules((rs) =>
      rs.map((r, j) => {
        if (j === i) return { ...r, days: r.days.includes(day) ? r.days.filter((d) => d !== day) : [...r.days, day] };
        // A day can belong to only one timing: ticking it here unticks it elsewhere.
        return r.days.includes(day) && !rs[i].days.includes(day) ? { ...r, days: r.days.filter((d) => d !== day) } : r;
      }),
    );
  const usedDays = new Set(rules.flatMap((r) => r.days));

  return (
    <form action={formAction} className="space-y-4">
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
      {centres && centres.length > 0 && (
        <div className="max-w-sm">
          <label className={ui.label} htmlFor="centre_id">Centre</label>
          <select
            className={ui.input}
            id="centre_id"
            name="centre_id"
            required
            defaultValue={initial.centre_id ?? (centres.length === 1 ? centres[0].id : "")}
          >
            <option value="" disabled>
              Choose the centre…
            </option>
            {centres.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <p className={`${ui.muted} mt-1 text-xs`}>Phone check-in for this batch only works at this centre.</p>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={ui.label}>Batch name</label>
          <input className={ui.input} name="name" defaultValue={initial.name} placeholder="XII Accounts B1" required />
        </div>
        <div>
          <label className={ui.label}>Subject (optional)</label>
          <input className={ui.input} name="subject" defaultValue={initial.subject ?? ""} />
        </div>
      </div>

      <input type="hidden" name="schedule" value={JSON.stringify(rules)} />
      <fieldset className="space-y-3">
        <legend className={ui.label}>Timings</legend>
        {rules.map((r, i) => (
          <div key={i} className="space-y-3 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-2">
              {WEEKDAYS.map((d) => (
                <label
                  key={d.value}
                  className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm ${
                    r.days.includes(d.value)
                      ? "border-blue-600 bg-blue-50 dark:bg-blue-950"
                      : "border-zinc-300 dark:border-zinc-700"
                  }`}
                >
                  <input type="checkbox" checked={r.days.includes(d.value)} onChange={() => toggleDay(i, d.value)} />
                  {d.short}
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className={ui.label}>Start</label>
                <input className={ui.input} type="time" value={r.start_time} onChange={(e) => update(i, { start_time: e.target.value })} required />
              </div>
              <div>
                <label className={ui.label}>End</label>
                <input className={ui.input} type="time" value={r.end_time} onChange={(e) => update(i, { end_time: e.target.value })} required />
              </div>
              {rules.length > 1 && (
                <button type="button" onClick={() => setRules((rs) => rs.filter((_, j) => j !== i))} className="pb-2 text-sm text-red-600 underline">
                  Remove this timing
                </button>
              )}
            </div>
          </div>
        ))}
        {usedDays.size < 7 && (
          <button
            type="button"
            onClick={() => setRules((rs) => [...rs, { days: [], start_time: "09:00", end_time: "10:00" }])}
            className={ui.buttonSecondary}
          >
            + Add timing for other days
          </button>
        )}
        <p className={ui.muted}>
          Use a second timing when the batch meets at a different time on some days, e.g. Wed &amp; Fri 4:00–5:00 PM and
          Sun 8:30–9:30 AM. Each day can be in only one timing.
        </p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-4">
        <div>
          <label className={ui.label}>Late after (min)</label>
          <input className={ui.input} type="number" min={0} max={120} name="late_after_min" defaultValue={initial.late_after_min} required />
        </div>
        <div>
          <label className={ui.label}>Absent after (min)</label>
          <input className={ui.input} type="number" min={1} max={180} name="absent_after_min" defaultValue={initial.absent_after_min} required />
        </div>
      </div>
      <p className={ui.muted}>
        Counted from that day&apos;s start time. Students checking in after the late cutoff are marked Late. When the absent
        cutoff passes, everyone not checked in is marked Absent and their parent gets a WhatsApp alert.
      </p>
      <label className="flex items-start gap-3 rounded-xl bg-zinc-50 p-3 text-sm dark:bg-zinc-900">
        <input type="checkbox" name="drop_in" defaultChecked={!!initial.drop_in} className="mt-1 size-4" />
        <span>
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">Drop-in batch (doubts / test)</span>
          <span className={`${ui.muted} block`}>
            Students come only when they need to: nobody is marked Late or Absent, no absent alerts are sent, and visits
            count as additional classes, not in the attendance %.
          </span>
        </span>
      </label>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : submitLabel}</button>
    </form>
  );
}

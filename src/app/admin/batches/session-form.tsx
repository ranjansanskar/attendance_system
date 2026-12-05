"use client";

import { DateInput } from "@/components/date-input";
import { useActionState } from "react";
import { ui, type ActionState } from "@/components/ui";
import { SearchSelect } from "@/components/search-select";

/** Cancel a class / mark a holiday / restore it, for one batch or all batches. */
export function SessionForm({
  action,
  defaultDate,
  allBatches,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  defaultDate: string;
  allBatches?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-3">
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
      <div className="grid gap-3 sm:grid-cols-[auto_auto_1fr_auto] sm:items-end">
        <div>
          <label className={ui.label}>Date</label>
          <DateInput name="date" defaultValue={defaultDate} required />
        </div>
        <div>
          <label className={ui.label}>Mark as</label>
          <SearchSelect
            name="status"
            defaultValue={allBatches ? "holiday" : "cancelled"}
            options={[
              { value: "holiday", label: "Holiday" },
              { value: "cancelled", label: "Class cancelled" },
              { value: "scheduled", label: "Restore (normal class)" },
            ]}
          />
        </div>
        <div>
          <label className={ui.label}>Note (optional)</label>
          <input className={ui.input} name="note" placeholder="Diwali / teacher on leave" />
        </div>
        <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Apply"}</button>
      </div>
      <label className="flex items-center gap-2 text-sm font-medium text-zinc-800 dark:text-zinc-200">
        <input type="checkbox" name="notify" defaultChecked className="h-4 w-4 accent-blue-600" />
        Notify students&apos; parents on WhatsApp (for a cancellation or holiday today or later)
      </label>
      <p className={ui.muted}>No attendance is taken and no absent alerts are sent on cancelled or holiday dates.</p>
    </form>
  );
}

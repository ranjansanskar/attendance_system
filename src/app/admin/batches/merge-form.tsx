"use client";

import { useActionState } from "react";
import { ui, type ActionState } from "@/components/ui";
import { SearchSelect } from "@/components/search-select";

export function MergeForm({
  action,
  others,
  suggestedName,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  others: { id: string; name: string; timings: string }[];
  suggestedName: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <form
      action={formAction}
      className="space-y-3"
      onSubmit={(e) => {
        if (!confirm("Merge the selected batch into this one? The other batch will be deleted after its timings, students and past attendance move here.")) {
          e.preventDefault();
        }
      }}
    >
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div>
          <label className={ui.label}>Batch to merge into this one</label>
          <SearchSelect
            name="source_id"
            required
            placeholder="Choose…"
            options={others.map((b) => ({ value: b.id, label: b.name, hint: b.timings }))}
          />
        </div>
        <div>
          <label className={ui.label}>Rename this batch to (optional)</label>
          <input className={ui.input} name="new_name" defaultValue={suggestedName} />
        </div>
        <button className={ui.buttonSecondary} disabled={pending}>{pending ? "Merging…" : "Merge"}</button>
      </div>
      <p className={ui.muted}>
        For a batch that was set up as two (e.g. “B1 (Wed/Fri)” and “B1 (Sun)”): its timings are added to this batch,
        its students join this batch, and its past classes and attendance move here. The two batches must not meet on
        the same weekday.
      </p>
    </form>
  );
}

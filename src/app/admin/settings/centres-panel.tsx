"use client";

import { useActionState } from "react";
import { ui } from "@/components/ui";
import { deleteCentre, saveCentre } from "./centre-actions";

type Centre = {
  id: string;
  name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  radius_m: number;
  batches: number;
};

/** Settings → Centres (admins only): add a centre, or edit / delete one. */
export function CentresPanel({ centres }: { centres: Centre[] }) {
  return (
    <div className="space-y-4">
      {centres.map((c) => (
        <CentreRow key={c.id} centre={c} />
      ))}
      <details className="rounded-2xl border-[1.5px] border-dashed border-zinc-300 p-4 dark:border-zinc-700" open={centres.length === 0}>
        <summary className="cursor-pointer font-semibold text-zinc-900 dark:text-zinc-100">+ Add a centre</summary>
        <div className="mt-4">
          <CentreForm id={null} submitLabel="Add centre" />
        </div>
      </details>
    </div>
  );
}

function CentreRow({ centre }: { centre: Centre }) {
  const [delState, delAction, deleting] = useActionState(deleteCentre.bind(null, centre.id), undefined);
  return (
    <div className="rounded-2xl border-[1.5px] border-zinc-200 p-4 dark:border-zinc-800">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">{centre.name}</p>
        <p className={ui.muted}>
          {centre.batches} batch{centre.batches === 1 ? "" : "es"}
          {centre.latitude == null && <span className="ml-2 font-semibold text-amber-700 dark:text-amber-300">· no location: check-in here skips the location check</span>}
        </p>
      </div>
      <CentreForm id={centre.id} initial={centre} submitLabel="Save" />
      <form action={delAction} className="mt-3">
        {delState?.error && <p className={`${ui.error} mb-2`}>{delState.error}</p>}
        <button
          className={ui.buttonDanger}
          disabled={deleting}
          onClick={(e) => {
            if (!confirm(`Delete ${centre.name}?`)) e.preventDefault();
          }}
        >
          Delete centre
        </button>
      </form>
    </div>
  );
}

function CentreForm({ id, initial, submitLabel }: { id: string | null; initial?: Centre; submitLabel: string }) {
  const [state, action, pending] = useActionState(saveCentre.bind(null, id), undefined);
  const f = (name: string) => `${id ?? "new"}-${name}`;
  return (
    <form action={action} className="space-y-3">
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={ui.label} htmlFor={f("name")}>Name</label>
          <input className={ui.input} id={f("name")} name="name" defaultValue={initial?.name ?? ""} placeholder="Indirapuram" required />
        </div>
        <div>
          <label className={ui.label} htmlFor={f("address")}>Address (optional)</label>
          <input className={ui.input} id={f("address")} name="address" defaultValue={initial?.address ?? ""} />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className={ui.label} htmlFor={f("lat")}>Latitude</label>
          <input className={ui.input} id={f("lat")} name="latitude" inputMode="decimal" defaultValue={initial?.latitude ?? ""} placeholder="28.6415" />
        </div>
        <div>
          <label className={ui.label} htmlFor={f("lng")}>Longitude</label>
          <input className={ui.input} id={f("lng")} name="longitude" inputMode="decimal" defaultValue={initial?.longitude ?? ""} placeholder="77.3712" />
        </div>
        <div>
          <label className={ui.label} htmlFor={f("radius")}>Allowed radius (metres)</label>
          <input className={ui.input} id={f("radius")} name="radius_m" type="number" min={20} max={2000} defaultValue={initial?.radius_m ?? 150} required />
        </div>
      </div>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : submitLabel}</button>
    </form>
  );
}

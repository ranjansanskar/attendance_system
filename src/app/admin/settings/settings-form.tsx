"use client";

import { useActionState } from "react";
import { ui } from "@/components/ui";
import { saveSettings } from "./actions";
import { SearchSelect } from "@/components/search-select";

type Settings = {
  institute_name: string;
  latitude: number | null;
  longitude: number | null;
  radius_m: number;
  face_mode: "off" | "if_enrolled" | "required";
  face_threshold: number;
};

/** showLocation: the single institute location, used only until centres are set up (migration 0010). */
export function SettingsForm({ initial, showLocation = true }: { initial: Settings; showLocation?: boolean }) {
  const [state, action, pending] = useActionState(saveSettings, undefined);
  return (
    <form action={action} className="space-y-4">
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
      <div>
        <label className={ui.label}>Institute name (used in WhatsApp messages)</label>
        <input className={ui.input} name="institute_name" defaultValue={initial.institute_name} required />
      </div>
      {showLocation && (
      <>
      <input type="hidden" name="has_location" value="1" />
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className={ui.label}>Latitude</label>
          <input className={ui.input} name="latitude" inputMode="decimal" defaultValue={initial.latitude ?? ""} placeholder="25.5941" />
        </div>
        <div>
          <label className={ui.label}>Longitude</label>
          <input className={ui.input} name="longitude" inputMode="decimal" defaultValue={initial.longitude ?? ""} placeholder="85.1376" />
        </div>
        <div>
          <label className={ui.label}>Allowed radius (metres)</label>
          <input className={ui.input} name="radius_m" type="number" min={20} max={2000} defaultValue={initial.radius_m} required />
        </div>
      </div>
      <p className={ui.muted}>
        To get the coordinates: open Google Maps, long-press the institute&apos;s entrance, and copy the two numbers shown.
        Phone check-ins farther than the radius are rejected (from Phase 2).
      </p>
      </>
      )}
      <div className="grid gap-4 border-t border-zinc-200 pt-4 sm:grid-cols-2 dark:border-zinc-800">
        <div>
          <label className={ui.label}>Face check on phone check-in</label>
          <SearchSelect
            name="face_mode"
            defaultValue={initial.face_mode}
            options={[
              { value: "if_enrolled", label: "Only for students with a registered face" },
              { value: "required", label: "Required for everyone" },
              { value: "off", label: "Off" },
            ]}
          />
        </div>
        <div>
          <label className={ui.label}>Face match level needed (%)</label>
          <input
            className={ui.input}
            name="face_threshold_pct"
            type="number"
            min={20}
            max={95}
            step={1}
            defaultValue={Math.round(initial.face_threshold * 100)}
            required
          />
        </div>
      </div>
      <p className={ui.muted}>
        Use “Only for students with a registered face” while you register everyone, then switch to “Required”. The match
        level starts at 50%. Raise it if strangers ever pass, lower it if genuine students often fail (check the scores on
        a student&apos;s attendance list).
      </p>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Save settings"}</button>
    </form>
  );
}

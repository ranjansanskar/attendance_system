"use client";

import { useActionState } from "react";
import { ui } from "@/components/ui";
import { runJobNow, saveWhatsappSettings, sendTestMessage } from "./actions";

function Feedback({ state }: { state: { ok?: string; error?: string } | undefined }) {
  return (
    <>
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
    </>
  );
}

export function WhatsappSettingsForm({ enabled, contact }: { enabled: boolean; contact: string | null }) {
  const [state, action, pending] = useActionState(saveWhatsappSettings, undefined);
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <label className="flex items-center gap-2 text-sm font-medium text-zinc-900 dark:text-zinc-100">
        <input type="checkbox" name="whatsapp_enabled" defaultChecked={enabled} className="h-4 w-4" />
        Send WhatsApp alerts to parents when a student is absent
      </label>
      <div className="max-w-xs">
        <label className={ui.label}>Contact number in the message (“For queries, please call …”)</label>
        <input className={ui.input} name="contact_phone" type="tel" defaultValue={contact ?? ""} placeholder="98765 43210" />
      </div>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Save"}</button>
    </form>
  );
}

export function TestMessageForm() {
  const [state, action, pending] = useActionState(sendTestMessage, undefined);
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className={ui.label}>Send a test message to</label>
          <input className={ui.input} name="phone" type="tel" placeholder="Your WhatsApp number" required />
        </div>
        <button className={ui.buttonSecondary} disabled={pending}>{pending ? "Sending…" : "Send test"}</button>
      </div>
    </form>
  );
}

export function RunNowForm() {
  const [state, action, pending] = useActionState(runJobNow, undefined);
  return (
    <form action={action} className="space-y-3">
      <Feedback state={state} />
      <button className={ui.buttonSecondary} disabled={pending}>{pending ? "Running…" : "Run the job now"}</button>
    </form>
  );
}

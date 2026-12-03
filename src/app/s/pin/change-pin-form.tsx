"use client";

import Link from "next/link";
import { useActionState } from "react";
import { ui } from "@/components/ui";
import { changeStudentPin } from "../actions";

const pinInput = `${ui.input} text-base tracking-[0.3em]`;

export function ChangePinForm() {
  const [state, action, pending] = useActionState(changeStudentPin, undefined);

  if (state?.ok) {
    return (
      <div className="space-y-4">
        <p className={ui.success}>{state.ok}</p>
        <Link href="/s" className={`${ui.button} w-full py-3.5 text-base`}>Done</Link>
      </div>
    );
  }

  return (
    <form action={action} className="space-y-4">
      {state?.error && <p className={ui.error}>{state.error}</p>}
      <div>
        <label className={ui.label} htmlFor="current_pin">Current PIN</label>
        <input
          className={pinInput}
          id="current_pin"
          name="current_pin"
          type="password"
          inputMode="numeric"
          pattern="\d{4,8}"
          autoComplete="current-password"
          required
        />
      </div>
      <div>
        <label className={ui.label} htmlFor="new_pin">New PIN (6 digits)</label>
        <input
          className={pinInput}
          id="new_pin"
          name="new_pin"
          type="password"
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          autoComplete="new-password"
          required
        />
      </div>
      <div>
        <label className={ui.label} htmlFor="confirm_pin">New PIN again</label>
        <input
          className={pinInput}
          id="confirm_pin"
          name="confirm_pin"
          type="password"
          inputMode="numeric"
          pattern="\d{6}"
          maxLength={6}
          autoComplete="new-password"
          required
        />
      </div>
      <ul className={`${ui.muted} space-y-1 text-xs`}>
        <li>• Don&apos;t use your parent&apos;s phone number, your birthday, or 111111 / 123456.</li>
        <li>• Don&apos;t share it. Forgot it? Ask the office to reset it.</li>
      </ul>
      <button className={`${ui.button} w-full py-3.5 text-base`} disabled={pending}>
        {pending ? "Saving…" : "Change PIN"}
      </button>
    </form>
  );
}

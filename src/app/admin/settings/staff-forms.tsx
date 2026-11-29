"use client";

import { useActionState } from "react";
import { ui } from "@/components/ui";
import { addStaff, resetStaffPassword } from "./staff-actions";

export function AddStaffForm() {
  const [state, action, pending] = useActionState(addStaff, undefined);
  return (
    <form action={action} className="space-y-3">
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
      <div className="grid gap-3 sm:grid-cols-4">
        <input className={ui.input} name="name" placeholder="Name" required />
        <input className={ui.input} name="email" type="email" placeholder="Email (used to log in)" required />
        <input className={ui.input} name="password" type="text" placeholder="Password (8+ characters)" minLength={8} required />
        <select className={ui.input} name="role" defaultValue="teacher">
          <option value="teacher">Teacher</option>
          <option value="kiosk">Kiosk device</option>
          <option value="admin">Admin</option>
        </select>
      </div>
      <button className={ui.button} disabled={pending}>{pending ? "Creating…" : "Add login"}</button>
      <p className={ui.muted}>
        <b>Teacher:</b> sees attendance and can mark students. <b>Kiosk device:</b> can only open the kiosk screens. Use
        it on the entrance laptop and phone, e.g. kiosk@ranjantutorials.com. <b>Admin:</b> full access.
      </p>
    </form>
  );
}

export function ResetPasswordForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(resetStaffPassword.bind(null, id), undefined);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input className={`${ui.input} w-40 py-1`} name="password" type="text" placeholder="New password" minLength={8} required />
      <button className="text-sm underline" disabled={pending}>Set</button>
      {state?.error && <span className="text-sm text-red-600">{state.error}</span>}
      {state?.ok && <span className="text-sm text-green-700">{state.ok}</span>}
    </form>
  );
}

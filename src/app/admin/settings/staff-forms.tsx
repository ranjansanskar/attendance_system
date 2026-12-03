"use client";

import { useActionState } from "react";
import { ui } from "@/components/ui";
import { addStaff, changeOwnPassword, resetStaffPassword } from "./staff-actions";

type Role = "boss" | "director" | "admin" | "teacher" | "kiosk";
const LABEL: Record<Role, string> = { boss: "Boss", director: "Director", admin: "Admin", teacher: "Teacher", kiosk: "Kiosk device" };

/** roles: the kinds of login this person may add (admins: teacher and kiosk; boss/director: all). */
export function AddStaffForm({ roles }: { roles: Role[] }) {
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
          {(["teacher", "kiosk", "admin", "director", "boss"] as Role[])
            .filter((r) => roles.includes(r))
            .map((r) => (
              <option key={r} value={r}>
                {LABEL[r]}
              </option>
            ))}
        </select>
      </div>
      <button className={ui.button} disabled={pending}>{pending ? "Creating…" : "Add login"}</button>
      <p className={ui.muted}>
        <b>Teacher:</b> sees and marks attendance for their batches. <b>Kiosk device:</b> can only open the kiosk screens.
        Use it on the entrance laptop and phone, e.g. kiosk@ranjantutorials.com. <b>Admin:</b> full access, but can only
        change their own password. <b>Boss / Director:</b> full access, and can change anyone&apos;s password and manage
        all logins.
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

export function ChangeOwnPasswordForm() {
  const [state, action, pending] = useActionState(changeOwnPassword, undefined);
  return (
    <form action={action} className="max-w-sm space-y-4">
      {state?.error && <p className={ui.error}>{state.error}</p>}
      {state?.ok && <p className={ui.success}>{state.ok}</p>}
      <div>
        <label className={ui.label} htmlFor="current_password">Current password</label>
        <input className={ui.input} id="current_password" name="current_password" type="password" autoComplete="current-password" required />
      </div>
      <div>
        <label className={ui.label} htmlFor="new_password">New password (8+ characters)</label>
        <input className={ui.input} id="new_password" name="new_password" type="password" minLength={8} autoComplete="new-password" required />
      </div>
      <div>
        <label className={ui.label} htmlFor="confirm_password">New password again</label>
        <input className={ui.input} id="confirm_password" name="confirm_password" type="password" minLength={8} autoComplete="new-password" required />
      </div>
      <button className={ui.button} disabled={pending}>{pending ? "Saving…" : "Change password"}</button>
    </form>
  );
}

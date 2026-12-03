import { requireStaff, ROLE_LABEL } from "@/lib/auth";
import { ui } from "@/components/ui";
import { ChangeOwnPasswordForm } from "../settings/staff-forms";

export const metadata = { title: "My account" };

/** Every staff login (teachers too) can change their own password here. */
export default async function AccountPage() {
  const { user, staff } = await requireStaff();
  return (
    <div className="space-y-6">
      <div>
        <h1 className={ui.h1}>My account</h1>
        <p className={`${ui.muted} mt-1`}>
          {staff.name} · {ROLE_LABEL[staff.role]} · {user.email}
        </p>
      </div>
      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-4`}>Change password</h2>
        <ChangeOwnPasswordForm />
        <p className={`${ui.muted} mt-4`}>Forgot your password? Ask the boss or director to set a new one.</p>
      </section>
    </div>
  );
}

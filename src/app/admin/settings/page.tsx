import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ui } from "@/components/ui";
import { SettingsForm } from "./settings-form";
import { CentresPanel } from "./centres-panel";
import { listCentres } from "@/lib/centre";
import { AddStaffForm, ResetPasswordForm } from "./staff-forms";
import { removeStaff } from "./staff-actions";

const ROLE_LABEL = { admin: "Admin", teacher: "Teacher", kiosk: "Kiosk device" } as const;

export default async function SettingsPage() {
  const { supabase, staff: me } = await requireAdmin();
  const db = createAdminClient();
  const [{ data: settings }, { data: staff }, { data: users }] = await Promise.all([
    supabase.from("app_settings").select("institute_name, latitude, longitude, radius_m, face_mode, face_threshold").eq("id", 1).single(),
    db.from("staff").select("id, name, role").order("role").order("name"),
    db.auth.admin.listUsers({ perPage: 200 }),
  ]);
  const emailById = new Map((users?.users ?? []).map((u) => [u.id, u.email ?? ""]));

  // Centres (migration 0010). null = not set up yet: the single location in "Institute" is used instead.
  const centres = await listCentres(db);
  const batchCount = new Map<string, number>();
  if (centres) {
    const { data: rows } = await db.from("batches").select("centre_id");
    for (const r of (rows ?? []) as { centre_id: string | null }[]) {
      if (r.centre_id) batchCount.set(r.centre_id, (batchCount.get(r.centre_id) ?? 0) + 1);
    }
  }

  return (
    <div className="space-y-6">
      <h1 className={ui.h1}>Settings</h1>
      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-4`}>Institute</h2>
        {settings && <SettingsForm initial={settings} showLocation={!centres} />}
      </section>

      {centres && (
        <section className={`${ui.card} space-y-4`}>
          <div>
            <h2 className={ui.h2}>Centres</h2>
            <p className={`${ui.muted} mt-1`}>
              Each batch belongs to one centre (set it on the batch&apos;s page). Phone check-in only works within that
              centre&apos;s radius. To get the location: open Google Maps, long-press the centre&apos;s entrance and copy the
              two numbers shown.
            </p>
          </div>
          <CentresPanel centres={centres.map((c) => ({ ...c, batches: batchCount.get(c.id) ?? 0 }))} />
        </section>
      )}

      <section className={`${ui.card} space-y-4`}>
        <h2 className={ui.h2}>Logins (staff and kiosk devices)</h2>
        <div className="overflow-x-auto">
          <table className={ui.table}>
            <thead>
              <tr>
                <th className={ui.th}>Name</th>
                <th className={ui.th}>Email</th>
                <th className={ui.th}>Role</th>
                <th className={ui.th}>Change password</th>
                <th className={ui.th}></th>
              </tr>
            </thead>
            <tbody>
              {(staff ?? []).map((s) => (
                <tr key={s.id}>
                  <td className={ui.td}>{s.name}</td>
                  <td className={ui.td}>{emailById.get(s.id) ?? "—"}</td>
                  <td className={ui.td}>{ROLE_LABEL[s.role as keyof typeof ROLE_LABEL] ?? s.role}</td>
                  <td className={ui.td}>
                    <ResetPasswordForm id={s.id} />
                  </td>
                  <td className={ui.td}>
                    {s.id !== me.id && (
                      <form action={removeStaff.bind(null, s.id)}>
                        <button className="text-sm text-red-600 underline">Remove</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 className="font-medium text-zinc-900 dark:text-zinc-100">Add a login</h3>
        <AddStaffForm />
      </section>
    </div>
  );
}

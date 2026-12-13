import { createAdminClient } from "@/lib/supabase/admin";
import { ui } from "@/components/ui";
import { AccountForm, FeeSettingsForm } from "../forms";
import { setAccountActive } from "../actions";
import { ACCOUNT_KIND_LABEL } from "../labels";

export const metadata = { title: "Fee accounts & settings" };
export const dynamic = "force-dynamic";

export default async function FeeAccountsPage() {
  const db = createAdminClient();
  const [{ data: accounts, error }, { data: settings }] = await Promise.all([
    db.from("payment_accounts").select("id, name, kind, details, active").order("active", { ascending: false }).order("name"),
    db.from("app_settings").select("fee_auto_reminders, fee_remind_days_before, fee_remind_overdue_days").eq("id", 1).single(),
  ]);
  if (error) return <p className={ui.error}>Run migrations 0017 and 0018 in Supabase first. ({error.message})</p>;

  return (
    <div className="space-y-6">
      <h1 className={ui.h1}>Accounts &amp; settings</h1>

      <section className={`${ui.card} space-y-4`}>
        <div>
          <h2 className={ui.h2}>Where money is received</h2>
          <p className={ui.muted}>
            Bank accounts, UPI IDs and cash desks. Every receipt records which one the money went into, so the report can be
            matched with each bank statement and each desk&apos;s cash.
          </p>
        </div>
        <AccountForm />
        {(accounts ?? []).length > 0 && (
          <ul className="divide-y divide-zinc-100 border-t border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800">
            {(accounts ?? []).map((a) => (
              <li key={a.id} className={`py-3 ${a.active ? "" : "opacity-60"}`}>
                <details>
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3">
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">{a.name}</span>
                    <span className={`${ui.muted} text-xs`}>{ACCOUNT_KIND_LABEL[a.kind]}{a.details ? ` · ${a.details}` : ""}</span>
                    {!a.active && <span className="rounded bg-zinc-200 px-2 py-0.5 text-xs dark:bg-zinc-800">Not in use</span>}
                    <span className="ml-auto text-sm text-blue-700 underline dark:text-blue-300">Edit</span>
                  </summary>
                  <div className="mt-3 space-y-2">
                    <AccountForm id={a.id} initial={a} />
                    <form action={setAccountActive.bind(null, a.id, !a.active)}>
                      <button className="text-sm underline">{a.active ? "Stop using (old receipts keep it)" : "Use again"}</button>
                    </form>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={`${ui.card} space-y-2`}>
        <h2 className={ui.h2}>Automatic reminders</h2>
        <p className={ui.muted}>
          Uses the WhatsApp template <code>fee_reminder</code> (approve it in YCloud first). Messages go to the parent&apos;s number,
          show on the Alerts page and in the student&apos;s follow-up history.
        </p>
        <FeeSettingsForm on={!!settings?.fee_auto_reminders} before={settings?.fee_remind_days_before ?? 3} after={settings?.fee_remind_overdue_days ?? 7} />
      </section>
    </div>
  );
}

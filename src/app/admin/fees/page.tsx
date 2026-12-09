import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, todayIST } from "@/lib/time";
import { addDays, balanceOf, dueStatus, rupees, syncDues, type Due, type DueStatus } from "@/lib/fees";
import { whatsappBlocked } from "@/lib/notifications";
import { matchesSearch } from "@/lib/search";
import { AutoSubmitForm } from "@/components/auto-submit-form";
import { SearchSelect } from "@/components/search-select";
import { chipBase, ui } from "@/components/ui";
import { FeeSettingsForm, RemindButton } from "./forms";
import { FEE_CHIP, FEE_LABEL, METHOD_LABEL } from "./labels";

export const metadata = { title: "Fees" };
export const dynamic = "force-dynamic";

type Row = Due & { students: { id: string; name: string; roll_no: string; active: boolean }; batches: { name: string } | null };

const VIEWS = [
  { key: "due", label: "Overdue + due in 7 days" },
  { key: "overdue", label: "Overdue" },
  { key: "unpaid", label: "All unpaid" },
  { key: "paid", label: "Paid" },
  { key: "all", label: "All" },
] as const;
type View = (typeof VIEWS)[number]["key"];

const inView = (view: View, s: DueStatus) =>
  view === "all" ||
  (view === "due" && (s === "overdue" || s === "due_soon")) ||
  (view === "overdue" && s === "overdue") ||
  (view === "unpaid" && s !== "paid" && s !== "waived") ||
  (view === "paid" && s === "paid");

export default async function FeesPage({ searchParams }: { searchParams: Promise<{ view?: string; batch?: string; q?: string }> }) {
  const sp = await searchParams;
  await requireAdmin();
  const view: View = VIEWS.some((v) => v.key === sp.view) ? (sp.view as View) : "due";
  const db = createAdminClient();
  const today = todayIST();

  try {
    await syncDues(db, { today });
  } catch (e) {
    return (
      <div className="space-y-4">
        <h1 className={ui.h1}>Fees</h1>
        <p className={ui.error}>
          The fees tables aren&apos;t set up yet. Run <code>supabase/migrations/0017_fees.sql</code> in Supabase (SQL Editor → New
          query → paste → Run), then reload. ({(e as Error).message})
        </p>
      </div>
    );
  }

  const monthStart = `${today.slice(0, 7)}-01`;
  const [{ data: dueRows }, { data: plans }, { data: settings }, { data: payments }, { data: reminded }, blocked] = await Promise.all([
    db
      .from("fee_dues")
      .select("id, student_id, batch_id, period_key, label, amount, due_date, paid_amount, waived, note, students!inner(id, name, roll_no, active), batches(name)")
      .gte("due_date", addDays(today, -400))
      .order("due_date")
      .limit(10000),
    db.from("fee_plans").select("batch_id, batches(name)"),
    db.from("app_settings").select("fee_auto_reminders, fee_remind_days_before, fee_remind_overdue_days").eq("id", 1).single(),
    db
      .from("fee_payments")
      .select("id, amount, paid_on, method, reference, fee_dues!inner(student_id, batch_id, label, students(name, roll_no)), staff(name)")
      .gte("paid_on", addDays(today, -60))
      .order("paid_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(500),
    db.from("notifications").select("student_id, created_at, status").eq("kind", "fee_reminder").gte("created_at", addDays(today, -30)).order("created_at", { ascending: false }),
    whatsappBlocked(db),
  ]);

  const batchFilter = sp.batch || "";
  const rows = ((dueRows ?? []) as unknown as Row[]).filter((d) => !batchFilter || d.batch_id === batchFilter);
  const withStatus = rows.map((d) => ({ ...d, status: dueStatus(d, today), balance: balanceOf(d) }));

  // Summary (for the chosen batch, whatever the view).
  const sum = (list: typeof withStatus) => list.reduce((s, d) => s + d.balance, 0);
  const people = (list: typeof withStatus) => new Set(list.map((d) => d.student_id)).size;
  const overdue = withStatus.filter((d) => d.status === "overdue");
  const soon = withStatus.filter((d) => d.status === "due_soon");
  const outstanding = withStatus.filter((d) => d.balance > 0);
  type Pay = { id: string; amount: number; paid_on: string; method: string; reference: string | null; fee_dues: { student_id: string; batch_id: string | null; label: string; students: { name: string; roll_no: string } }; staff: { name: string } | null };
  const pays = ((payments ?? []) as unknown as Pay[]).filter((p) => !batchFilter || p.fee_dues.batch_id === batchFilter);
  const collected = pays.filter((p) => p.paid_on >= monthStart).reduce((s, p) => s + Number(p.amount), 0);

  // One row per student.
  const lastReminder = new Map<string, string>();
  for (const r of reminded ?? []) if (!lastReminder.has(r.student_id)) lastReminder.set(r.student_id, r.created_at);
  const shown = withStatus.filter((d) => inView(view, d.status) && (!sp.q || matchesSearch(sp.q, { text: `${d.students.name} ${d.students.roll_no} ${d.label}` })));
  const students = new Map<string, { student: Row["students"]; dues: typeof shown }>();
  for (const d of shown) {
    const s = students.get(d.student_id) ?? { student: d.students, dues: [] };
    s.dues.push(d);
    students.set(d.student_id, s);
  }
  const list = [...students.values()].sort((a, b) => a.dues[0].due_date.localeCompare(b.dues[0].due_date) || a.student.name.localeCompare(b.student.name));
  const remindable = shown.filter((d) => d.balance > 0);

  const batchOptions = ((plans ?? []) as unknown as { batch_id: string; batches: { name: string } }[])
    .map((p) => ({ value: p.batch_id, label: p.batches.name }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const qs = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ ...(sp.batch ? { batch: sp.batch } : {}), ...(sp.q ? { q: sp.q } : {}), view, ...patch });
    return `/admin/fees?${p}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className={ui.h1}>Fees</h1>
        <Link href="/admin/fees/plans" className={`${ui.buttonSecondary} ml-auto`}>Fee plans by batch</Link>
      </div>

      {batchOptions.length === 0 && (
        <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          No batch has a fee plan yet. <Link href="/admin/fees/plans" className="font-semibold underline">Set the fee for each batch</Link> and dues
          will appear here.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Overdue" value={rupees(sum(overdue))} sub={`${people(overdue)} student${people(overdue) === 1 ? "" : "s"}`} tone="red" />
        <Tile label="Due in next 7 days" value={rupees(sum(soon))} sub={`${people(soon)} student${people(soon) === 1 ? "" : "s"}`} tone="amber" />
        <Tile label="Collected this month" value={rupees(collected)} sub={pays.filter((p) => p.paid_on >= monthStart).length + " payments"} tone="green" />
        <Tile label="Total still to collect" value={rupees(sum(outstanding))} sub="incl. upcoming dues" tone="zinc" />
      </div>

      <section className={ui.card}>
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <AutoSubmitForm className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="view" value={view} />
            <div className="w-64">
              <label className={ui.label} htmlFor="fee-batch">Batch</label>
              <SearchSelect id="fee-batch" name="batch" defaultValue={batchFilter} options={[{ value: "", label: "All batches" }, ...batchOptions]} submitOnChange />
            </div>
            <div className="w-56">
              <label className={ui.label} htmlFor="fee-q">Search</label>
              <input id="fee-q" className={ui.input} name="q" defaultValue={sp.q ?? ""} placeholder="Name or roll no. ↵" />
            </div>
          </AutoSubmitForm>
          <div className="ml-auto">
            {blocked ? (
              <p className="max-w-xs text-xs text-amber-800 dark:text-amber-300">{blocked.replace(", so no message was sent", "")}</p>
            ) : (
              <RemindButton
                dueIds={remindable.map((d) => d.id)}
                label={`Send reminder to ${people(remindable)} famil${people(remindable) === 1 ? "y" : "ies"} shown`}
                secondary={false}
              />
            )}
          </div>
        </div>
        <nav className="mb-3 flex flex-wrap gap-2 text-sm" aria-label="Which fees">
          {VIEWS.map((v) => (
            <Link
              key={v.key}
              href={qs({ view: v.key })}
              aria-current={v.key === view ? "page" : undefined}
              className={`rounded-full px-3 py-1 font-semibold ${v.key === view ? "bg-blue-900 text-white dark:bg-blue-500" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"}`}
            >
              {v.label}
            </Link>
          ))}
        </nav>

        {list.length === 0 ? (
          <p className={ui.muted}>{view === "due" ? "Nothing overdue or due in the next 7 days. 🎉" : "No fees match."}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={ui.table}>
              <thead>
                <tr>
                  <th className={ui.th}>Student</th>
                  <th className={ui.th}>Fees</th>
                  <th className={`${ui.th} text-right`}>Balance</th>
                  <th className={ui.th}>Last reminder</th>
                  <th className={ui.th}></th>
                </tr>
              </thead>
              <tbody>
                {list.map(({ student, dues }) => {
                  const bal = dues.reduce((s, d) => s + d.balance, 0);
                  const last = lastReminder.get(student.id);
                  return (
                    <tr key={student.id} className="align-top">
                      <td className={ui.td}>
                        <Link href={`/admin/fees/students/${student.id}`} className="font-semibold underline">{student.name}</Link>
                        <span className={`${ui.muted} block text-xs`}>#{student.roll_no}{!student.active && " · left"}</span>
                      </td>
                      <td className={ui.td}>
                        <ul className="space-y-1">
                          {dues.map((d) => (
                            <li key={d.id} className="flex flex-wrap items-center gap-2">
                              <span className={`${chipBase} ${FEE_CHIP[d.status]}`}>{FEE_LABEL[d.status]}</span>
                              <span>{d.label}</span>
                              <span className={`${ui.muted} text-xs`}>
                                due {formatDate(d.due_date)} · {rupees(d.amount)}
                                {Number(d.paid_amount) > 0 && d.balance > 0 && ` · paid ${rupees(d.paid_amount)}`}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </td>
                      <td className={`${ui.td} text-right font-semibold whitespace-nowrap`}>{bal > 0 ? rupees(bal) : "—"}</td>
                      <td className={`${ui.td} text-xs whitespace-nowrap`}>{last ? formatDate(last) : <span className={ui.muted}>Never</span>}</td>
                      <td className={`${ui.td} whitespace-nowrap`}>
                        <div className="flex flex-col items-start gap-1">
                          <Link href={`/admin/fees/students/${student.id}`} className="text-sm font-semibold text-blue-700 underline dark:text-blue-300">
                            Record payment
                          </Link>
                          {bal > 0 && !blocked && <RemindButton dueIds={dues.filter((d) => d.balance > 0).map((d) => d.id)} label="Send reminder" />}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-3`}>Recent payments</h2>
        {pays.length === 0 ? (
          <p className={ui.muted}>No payments in the last 60 days.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={ui.table}>
              <thead>
                <tr>
                  <th className={ui.th}>Date</th>
                  <th className={ui.th}>Student</th>
                  <th className={ui.th}>For</th>
                  <th className={`${ui.th} text-right`}>Amount</th>
                  <th className={ui.th}>Mode</th>
                  <th className={ui.th}>Received by</th>
                </tr>
              </thead>
              <tbody>
                {pays.slice(0, 25).map((p) => (
                  <tr key={p.id}>
                    <td className={`${ui.td} whitespace-nowrap`}>{formatDate(p.paid_on)}</td>
                    <td className={ui.td}>
                      <Link href={`/admin/fees/students/${p.fee_dues.student_id}`} className="underline">{p.fee_dues.students.name}</Link>
                    </td>
                    <td className={ui.td}>{p.fee_dues.label}</td>
                    <td className={`${ui.td} text-right font-semibold`}>{rupees(p.amount)}</td>
                    <td className={ui.td}>
                      {METHOD_LABEL[p.method] ?? p.method}
                      {p.reference && <span className={`${ui.muted} block text-xs`}>{p.reference}</span>}
                    </td>
                    <td className={ui.td}>{p.staff?.name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={`${ui.card} space-y-2`}>
        <h2 className={ui.h2}>Automatic reminders</h2>
        <p className={ui.muted}>
          Uses the WhatsApp template <code>fee_reminder</code> (approve it in YCloud first). Messages go to the parent&apos;s number
          and show on the Alerts page.
        </p>
        <FeeSettingsForm
          on={!!settings?.fee_auto_reminders}
          before={settings?.fee_remind_days_before ?? 3}
          after={settings?.fee_remind_overdue_days ?? 7}
        />
      </section>
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub: string; tone: "red" | "amber" | "green" | "zinc" }) {
  const bar = { red: "bg-red-500", amber: "bg-amber-500", green: "bg-green-600", zinc: "bg-blue-900 dark:bg-blue-400" }[tone];
  return (
    <div className={`${ui.card} relative overflow-hidden`}>
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1.5 ${bar}`} />
      <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase dark:text-zinc-400">{label}</p>
      <p className="font-display mt-1 text-2xl font-extrabold text-zinc-900 dark:text-zinc-100">{value}</p>
      <p className={`${ui.muted} text-xs`}>{sub}</p>
    </div>
  );
}

import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, todayIST } from "@/lib/time";
import { refreshFees, rupees } from "@/lib/fees";
import { buildFeeReport } from "@/lib/fee-report";
import { AutoSubmitForm } from "@/components/auto-submit-form";
import { DateInput } from "@/components/date-input";
import { SearchSelect } from "@/components/search-select";
import { chipBase, ui } from "@/components/ui";
import { PrintButton } from "@/app/admin/reports/print-button";
import { CLOSED_LABEL, FLAG_CHIP, FLAG_LABEL, METHOD_LABEL } from "../labels";
import { Timeline } from "../timeline";

export const metadata = { title: "Fee report" };
export const dynamic = "force-dynamic";

type SP = { from?: string; to?: string; batch?: string; centre?: string; account?: string; method?: string };
const isDate = (s?: string) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export default async function FeeReportPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const db = createAdminClient();
  const today = todayIST();
  const from = isDate(sp.from) ? sp.from! : `${today.slice(0, 7)}-01`;
  const to = isDate(sp.to) && sp.to! >= from ? sp.to! : today;
  try {
    await refreshFees(db);
  } catch (e) {
    return <p className={ui.error}>Run migrations 0017 and 0018 in Supabase first. ({(e as Error).message})</p>;
  }

  const [r, { data: batches }, { data: centres }, { data: accounts }, { data: s }] = await Promise.all([
    buildFeeReport(db, { from, to, batch: sp.batch, centre: sp.centre, account: sp.account, method: sp.method, today }),
    db.from("batches").select("id, name").eq("active", true).order("name"),
    db.from("centres").select("id, name").order("name"),
    db.from("payment_accounts").select("id, name").order("name"),
    db.from("app_settings").select("institute_name").eq("id", 1).single(),
  ]);
  const query = new URLSearchParams(Object.entries({ ...sp, from, to }).filter(([, v]) => v) as [string, string][]);
  const overdueTotal = r.outstanding.reduce((t, o) => t + o.overdue, 0);
  const upcomingTotal = r.outstanding.reduce((t, o) => t + o.upcoming, 0);
  const accountName = (accounts ?? []).find((a) => a.id === sp.account)?.name;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h1 className={ui.h1}>Fee report</h1>
          <p className={ui.muted}>
            {s?.institute_name} · {r.scopeLabel} · {formatDate(from)} – {formatDate(to)}
            {accountName && ` · into ${accountName}`}
            {sp.method && ` · ${METHOD_LABEL[sp.method]}`}
          </p>
        </div>
        <div className="ml-auto flex gap-2 print:hidden">
          <a href={`/api/fees/export?${query}`} className={ui.buttonSecondary}>Download Excel</a>
          <PrintButton />
        </div>
      </div>

      <AutoSubmitForm className={`${ui.card} grid gap-3 sm:grid-cols-3 lg:grid-cols-6 print:hidden`}>
        <div>
          <label className={ui.label}>From</label>
          <DateInput name="from" defaultValue={from} />
        </div>
        <div>
          <label className={ui.label}>To</label>
          <DateInput name="to" defaultValue={to} max={today} />
        </div>
        <div>
          <label className={ui.label} htmlFor="fr-batch">Batch</label>
          <SearchSelect id="fr-batch" name="batch" defaultValue={sp.batch ?? ""} options={[{ value: "", label: "All batches" }, ...(batches ?? []).map((b) => ({ value: b.id, label: b.name }))]} submitOnChange />
        </div>
        {(centres ?? []).length > 1 && (
          <div>
            <label className={ui.label} htmlFor="fr-centre">Centre</label>
            <SearchSelect id="fr-centre" name="centre" defaultValue={sp.centre ?? ""} options={[{ value: "", label: "All centres" }, ...(centres ?? []).map((c) => ({ value: c.id, label: c.name }))]} submitOnChange />
          </div>
        )}
        <div>
          <label className={ui.label} htmlFor="fr-acc">Account</label>
          <SearchSelect id="fr-acc" name="account" defaultValue={sp.account ?? ""} options={[{ value: "", label: "All accounts" }, ...(accounts ?? []).map((a) => ({ value: a.id, label: a.name }))]} submitOnChange />
        </div>
        <div>
          <label className={ui.label} htmlFor="fr-mode">Mode</label>
          <SearchSelect id="fr-mode" name="method" defaultValue={sp.method ?? ""} options={[{ value: "", label: "All modes" }, ...Object.entries(METHOD_LABEL).map(([value, label]) => ({ value, label }))]} submitOnChange />
        </div>
      </AutoSubmitForm>

      {/* ---------- Collections ---------- */}
      <section className={`${ui.card} space-y-4`}>
        <h2 className={ui.h2}>Collections</h2>
        <div className="flex flex-wrap gap-x-10 gap-y-3">
          <Stat label="Received" value={rupees(r.totals.received)} tone="text-green-700 dark:text-green-400" />
          <Stat label="Cheques not cleared" value={rupees(r.totals.pendingCheques)} tone="text-blue-700 dark:text-blue-300" />
          <Stat label="Bounced cheques" value={rupees(r.totals.bounced)} tone={r.totals.bounced ? "text-red-700 dark:text-red-400" : ""} />
          <Stat label="Receipts" value={String(r.receipts.length)} />
        </div>
        <div className="grid gap-6 md:grid-cols-2">
          <Totals title="By account" rows={r.totals.byAccount} total={r.totals.received} />
          <Totals title="By mode" rows={r.totals.byMethod.map(([k, v]) => [METHOD_LABEL[k] ?? k, v])} total={r.totals.received} />
        </div>
        {r.receipts.length > 0 && (
          <details open={r.receipts.length <= 30}>
            <summary className="cursor-pointer text-sm font-semibold underline">All receipts ({r.receipts.length})</summary>
            <div className="mt-3 overflow-x-auto">
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th className={ui.th}>Date</th>
                    <th className={ui.th}>Receipt</th>
                    <th className={ui.th}>Student</th>
                    <th className={`${ui.th} text-right`}>Amount</th>
                    <th className={ui.th}>Mode</th>
                    <th className={ui.th}>Reference</th>
                    <th className={ui.th}>Into</th>
                    <th className={ui.th}>By</th>
                  </tr>
                </thead>
                <tbody>
                  {r.receipts.map((x) => (
                    <tr key={x.id}>
                      <td className={`${ui.td} whitespace-nowrap`}>{formatDate(x.paid_on)}</td>
                      <td className={ui.td}>#{x.receipt_no}</td>
                      <td className={ui.td}>
                        <Link href={`/admin/fees/students/${x.student_id}`} className="underline">{x.students.name}</Link>
                      </td>
                      <td className={`${ui.td} text-right font-semibold ${x.cheque_status === "bounced" ? "line-through opacity-60" : ""}`}>{rupees(x.inScope)}</td>
                      <td className={ui.td}>
                        {METHOD_LABEL[x.method]}
                        {x.cheque_status && x.cheque_status !== "cleared" && <span className={`${ui.muted} block text-xs`}>{x.cheque_status === "bounced" ? "Bounced" : "Not cleared"}</span>}
                      </td>
                      <td className={`${ui.td} text-xs`}>{x.reference ?? "—"}</td>
                      <td className={ui.td}>{x.payment_accounts?.name ?? "—"}</td>
                      <td className={ui.td}>{x.staff?.name ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>

      {/* ---------- Outstanding ---------- */}
      <section className={`${ui.card} space-y-3`}>
        <div className="flex flex-wrap items-baseline gap-3">
          <h2 className={ui.h2}>Outstanding today</h2>
          <span className={ui.muted}>
            {rupees(overdueTotal)} overdue · {rupees(upcomingTotal)} not yet due · {r.outstanding.filter((o) => o.overdue > 0).length} students overdue
          </span>
        </div>
        {r.outstanding.length === 0 ? (
          <p className={ui.muted}>Nothing outstanding. 🎉</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={ui.table}>
              <thead>
                <tr>
                  <th className={ui.th}>Student</th>
                  <th className={`${ui.th} text-right`}>Overdue</th>
                  <th className={ui.th}>Days</th>
                  <th className={`${ui.th} text-right`}>Not yet due</th>
                  <th className={ui.th}>Follow-up</th>
                  <th className={ui.th}>Last said</th>
                </tr>
              </thead>
              <tbody>
                {r.outstanding.map((o) => (
                  <tr key={o.student.id} className="align-top">
                    <td className={ui.td}>
                      <Link href={`/admin/fees/students/${o.student.id}`} className="font-semibold underline">{o.student.name}</Link>
                      <span className={`${ui.muted} block text-xs`}>#{o.student.roll_no} · {o.batches.join(", ")}</span>
                    </td>
                    <td className={`${ui.td} text-right font-semibold ${o.overdue ? "text-red-700 dark:text-red-400" : ""}`}>{o.overdue ? rupees(o.overdue) : "—"}</td>
                    <td className={ui.td}>{o.daysOverdue || "—"}</td>
                    <td className={`${ui.td} text-right`}>{o.upcoming ? rupees(o.upcoming) : "—"}</td>
                    <td className={`${ui.td} text-xs`}>
                      {o.case ? (
                        <>
                          <span className={`${chipBase} ${FLAG_CHIP[o.case.flag]}`}>{FLAG_LABEL[o.case.flag]}</span>
                          {o.case.promise && <span className="block">Promised by {formatDate(o.case.promise.date)}</span>}
                          {o.case.next && <span className={`${ui.muted} block`}>Next {formatDate(o.case.next)}</span>}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className={`${ui.td} max-w-xs text-xs`}>
                      {o.case?.last ? (
                        <>
                          <span className={ui.muted}>{formatDate(o.case.last.created_at)}: </span>
                          {o.case.last.remark ?? "—"}
                        </>
                      ) : (
                        <span className={ui.muted}>No follow-up yet</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ---------- Cases ---------- */}
      <section className={`${ui.card} space-y-3`}>
        <h2 className={ui.h2}>Follow-up cases in this period</h2>
        <p className={ui.muted}>
          {r.cases.filter((c) => c.status === "open").length} open · {r.cases.filter((c) => c.status === "closed").length} closed (
          {r.cases.filter((c) => c.closed_reason === "paid").length} after the fees were received)
        </p>
        {r.cases.length === 0 ? (
          <p className={ui.muted}>No cases.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {r.cases.map((c) => (
              <li key={c.id} className="py-3">
                <details>
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">{c.student.name}</span>
                    <span className={`${chipBase} ${FLAG_CHIP[c.flag]}`}>{c.status === "closed" && c.closed_reason ? CLOSED_LABEL[c.closed_reason] : FLAG_LABEL[c.flag]}</span>
                    <span className={`${ui.muted} text-xs`}>
                      opened {formatDate(c.opened_at)}
                      {c.open_amount ? ` (${rupees(c.open_amount)} overdue)` : ""}
                      {c.closed_at && ` · closed ${formatDate(c.closed_at)}`} · {c.notes.filter((n) => n.kind === "call" || n.kind === "whatsapp" || n.kind === "in_person").length} follow-ups
                    </span>
                    <span className="ml-auto text-sm underline print:hidden">History</span>
                  </summary>
                  <div className="mt-3">
                    <Timeline notes={c.notes} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">{label}</p>
      <p className={`font-display text-xl font-extrabold text-zinc-900 dark:text-zinc-100 ${tone}`}>{value}</p>
    </div>
  );
}

function Totals({ title, rows, total }: { title: string; rows: [string, number][]; total: number }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-bold text-zinc-800 dark:text-zinc-200">{title}</h3>
      {rows.length === 0 ? (
        <p className={ui.muted}>Nothing received.</p>
      ) : (
        <table className={ui.table}>
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <td className={ui.td}>{k}</td>
                <td className={`${ui.td} text-right font-semibold tabular-nums`}>{rupees(v)}</td>
                <td className={`${ui.td} w-16 text-right text-xs text-zinc-500`}>{total ? Math.round((v / total) * 100) : 0}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

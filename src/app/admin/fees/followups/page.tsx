import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, todayIST } from "@/lib/time";
import { addDays, refreshFees, rupees } from "@/lib/fees";
import { FLAG_ORDER, loadCases, type CaseRow } from "@/lib/fee-report";
import { matchesSearch } from "@/lib/search";
import { AutoSubmitForm } from "@/components/auto-submit-form";
import { chipBase, ui } from "@/components/ui";
import { FollowupForm } from "../forms";
import { CLOSED_LABEL, FLAG_CHIP, FLAG_LABEL } from "../labels";
import { Timeline } from "../timeline";

export const metadata = { title: "Fee follow-ups" };
export const dynamic = "force-dynamic";

const VIEWS = [
  { key: "todo", label: "To do today" },
  { key: "waiting", label: "Waiting on a promise" },
  { key: "open", label: "All open" },
  { key: "closed", label: "Closed (last 60 days)" },
] as const;
type View = (typeof VIEWS)[number]["key"];

export default async function FollowupsPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string }> }) {
  const sp = await searchParams;
  const view: View = VIEWS.some((v) => v.key === sp.view) ? (sp.view as View) : "todo";
  const db = createAdminClient();
  const today = todayIST();
  try {
    await refreshFees(db);
  } catch (e) {
    return <p className={ui.error}>Run migrations 0017 and 0018 in Supabase first. ({(e as Error).message})</p>;
  }
  const all = await loadCases(db, { status: "all", since: addDays(today, -60), today });
  const open = all.filter((c) => c.status === "open");
  const pick = (c: CaseRow) =>
    view === "todo" ? c.flag === "broken" || c.flag === "due" || c.flag === "new" : view === "waiting" ? c.flag === "waiting" : view === "open" ? c.status === "open" : c.status === "closed";
  const list = all
    .filter(pick)
    .filter((c) => !sp.q || matchesSearch(sp.q, { text: `${c.student.name} ${c.student.roll_no} ${c.batches.join(" ")}` }))
    .sort((a, b) => FLAG_ORDER[a.flag] - FLAG_ORDER[b.flag] || b.daysOverdue - a.daysOverdue);
  const count = (k: View) => all.filter((c) => (k === "todo" ? c.flag === "broken" || c.flag === "due" || c.flag === "new" : k === "waiting" ? c.flag === "waiting" : k === "open" ? c.status === "open" : c.status === "closed")).length;
  const broken = open.filter((c) => c.flag === "broken");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <h1 className={ui.h1}>Fee follow-ups</h1>
          <p className={ui.muted}>
            A case opens by itself when a fee is overdue and closes once it is received. {open.length} open ·{" "}
            {rupees(open.reduce((s, c) => s + c.overdue, 0))} overdue
            {broken.length > 0 && <span className="font-semibold text-red-700 dark:text-red-400"> · {broken.length} broken promise{broken.length === 1 ? "" : "s"}</span>}
          </p>
        </div>
        <AutoSubmitForm className="ml-auto">
          <input type="hidden" name="view" value={view} />
          <label className="sr-only" htmlFor="fu-q">Search</label>
          <input id="fu-q" className={`${ui.input} w-56`} name="q" defaultValue={sp.q ?? ""} placeholder="Name, roll no., batch ↵" />
        </AutoSubmitForm>
      </div>

      <nav className="flex flex-wrap gap-2 text-sm" aria-label="Which cases">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={`/admin/fees/followups?view=${v.key}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`}
            aria-current={v.key === view ? "page" : undefined}
            className={`rounded-full px-3 py-1 font-semibold ${v.key === view ? "bg-blue-900 text-white dark:bg-blue-500" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-300"}`}
          >
            {v.label} <span className="opacity-70">{count(v.key)}</span>
          </Link>
        ))}
      </nav>

      {list.length === 0 ? (
        <p className={`${ui.card} ${ui.muted}`}>{view === "todo" ? "No follow-ups due today. 🎉" : "No cases here."}</p>
      ) : (
        <ul className="space-y-3">
          {list.map((c) => (
            <li key={c.id} className={`${ui.card} ${c.flag === "broken" ? "ring-2 ring-red-500/60" : ""}`}>
              <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
                <div className="min-w-52">
                  <Link href={`/admin/fees/students/${c.student.id}`} className="font-display text-lg font-bold text-zinc-900 underline dark:text-zinc-100">
                    {c.student.name}
                  </Link>
                  <span className={`${ui.muted} block text-xs`}>#{c.student.roll_no} · {c.batches.join(", ") || "no batch"}</span>
                  <a href={`tel:${c.student.parent_phone}`} className="mt-1 inline-block text-sm font-semibold text-blue-700 underline dark:text-blue-300">
                    📞 {c.student.parent_name ? `${c.student.parent_name} · ` : ""}{c.student.parent_phone}
                  </a>
                </div>
                <div>
                  <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Overdue</p>
                  <p className="font-display text-xl font-extrabold text-red-700 dark:text-red-400">{c.status === "open" ? rupees(c.overdue) : "—"}</p>
                  {c.status === "open" && c.daysOverdue > 0 && <p className={`${ui.muted} text-xs`}>{c.daysOverdue} days (since {formatDate(c.oldestDue!)})</p>}
                </div>
                <div className="space-y-1 text-sm">
                  <span className={`${chipBase} ${FLAG_CHIP[c.flag]}`}>{FLAG_LABEL[c.flag]}</span>
                  {c.status === "closed" && c.closed_reason && (
                    <p className={`${ui.muted} text-xs`}>{CLOSED_LABEL[c.closed_reason]} · {formatDate(c.closed_at!)}</p>
                  )}
                  {c.promise && c.status === "open" && (
                    <p className={c.flag === "broken" ? "font-semibold text-red-700 dark:text-red-400" : ""}>
                      Promised {c.promise.amount ? rupees(c.promise.amount) : "payment"} by {formatDate(c.promise.date)}
                    </p>
                  )}
                  {c.next && c.status === "open" && <p className={c.next <= today ? "font-semibold" : ui.muted}>Next follow-up {formatDate(c.next)}</p>}
                </div>
                <div className="min-w-60 flex-1 text-sm">
                  {c.last ? (
                    <>
                      <p className={`${ui.muted} text-xs`}>Last: {formatDate(c.last.created_at)}{c.last.staff ? ` · ${c.last.staff.name}` : ""}</p>
                      <p className="line-clamp-3">{c.last.remark || "—"}</p>
                    </>
                  ) : (
                    <p className={ui.muted}>Opened {formatDate(c.opened_at)} · nobody has followed up yet.</p>
                  )}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                {c.status === "open" && (
                  <details className="w-full">
                    <summary className="cursor-pointer text-sm font-semibold text-blue-700 underline dark:text-blue-300">+ Add follow-up</summary>
                    <div className="mt-3">
                      <FollowupForm studentId={c.student.id} compact />
                    </div>
                  </details>
                )}
                <details className="w-full">
                  <summary className="cursor-pointer text-sm text-zinc-600 underline dark:text-zinc-400">History ({c.notes.length})</summary>
                  <div className="mt-3">
                    <Timeline notes={c.notes} />
                  </div>
                </details>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

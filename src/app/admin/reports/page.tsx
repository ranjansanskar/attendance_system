import Link from "next/link";
import { allowedBatchIds, requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildReport, parseRange, type Report } from "@/lib/reports";
import { todayIST } from "@/lib/time";
import { formatPhone } from "@/lib/phone";
import { chipBase, statusChip, statusLabel, statusSymbol, ui } from "@/components/ui";

export const metadata = { title: "Reports" };
export const dynamic = "force-dynamic";

const fmtPct = (p: number | null) => (p === null ? "—" : `${p}%`);
const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; batch?: string; min?: string }>;
}) {
  const sp = await searchParams;
  await requireStaff();
  const db = createAdminClient();
  const today = todayIST();
  const { from, to } = parseRange(today, sp.from, sp.to);
  const minPct = Math.min(100, Math.max(1, Number(sp.min) || 75));

  const scope = await allowedBatchIds();
  let batchQuery = db.from("batches").select("id, name, active").order("name");
  if (scope) batchQuery = batchQuery.in("id", scope);
  const { data: allBatches } = await batchQuery;
  const batchId = (allBatches ?? []).some((b) => b.id === sp.batch) ? sp.batch! : null;
  const report = await buildReport(db, from, to, batchId, scope);

  const low = report.students.filter((s) => s.pct !== null && s.pct < minPct);
  const qs = new URLSearchParams({ from, to, ...(batchId ? { batch: batchId } : {}), min: String(minPct) }).toString();
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = new Date(Date.parse(monthStart) - 86_400_000).toISOString().slice(0, 10);
  const lastMonthStart = `${lastMonthEnd.slice(0, 7)}-01`;
  const preset = (f: string, t: string) =>
    `/admin/reports?${new URLSearchParams({ from: f, to: t, ...(batchId ? { batch: batchId } : {}), min: String(minPct) })}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className={ui.h1}>Reports</h1>
        <div className="ml-auto flex gap-2">
          <a href={`/api/reports/export?format=xlsx&${qs}`} className={ui.button}>Download Excel</a>
          <a href={`/api/reports/export?format=pdf&${qs}`} className={ui.buttonSecondary}>Download PDF</a>
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-3">
        <div>
          <label className={ui.label}>From</label>
          <input className={ui.input} type="date" name="from" defaultValue={from} max={today} />
        </div>
        <div>
          <label className={ui.label}>To</label>
          <input className={ui.input} type="date" name="to" defaultValue={to} max={today} />
        </div>
        <div>
          <label className={ui.label}>Batch</label>
          <select className={ui.input} name="batch" defaultValue={batchId ?? ""}>
            <option value="">{scope ? "All my batches" : "All batches"}</option>
            {(allBatches ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.active ? "" : " (inactive)"}
              </option>
            ))}
          </select>
        </div>
        <div className="w-28">
          <label className={ui.label}>Flag below (%)</label>
          <input className={ui.input} type="number" name="min" min={1} max={100} defaultValue={minPct} />
        </div>
        <button className={ui.buttonSecondary}>Show</button>
        <span className="flex gap-3 pb-2 text-sm">
          <Link className="underline" href={preset(monthStart, today)}>This month</Link>
          <Link className="underline" href={preset(lastMonthStart, lastMonthEnd)}>Last month</Link>
        </span>
      </form>

      <div className="grid gap-4 sm:grid-cols-4">
        <Tile label="Overall attendance" value={fmtPct(report.totals.pct)} warn={report.totals.pct !== null && report.totals.pct < minPct} />
        <Tile label="Present" value={String(report.totals.present)} />
        <Tile label="Late" value={String(report.totals.late)} />
        <Tile label="Absent" value={String(report.totals.absent + report.totals.unmarked)} sub={report.totals.unmarked ? `incl. ${report.totals.unmarked} not marked` : undefined} />
      </div>

      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-1`}>Daily attendance</h2>
        <p className={`${ui.muted} mb-3`}>
          {shortDate(from)} – {shortDate(to)} · each bar is one day&apos;s attendance across the selected batches
        </p>
        <TrendChart days={report.days} min={minPct} />
      </section>

      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-3`}>
          Below {minPct}% <span className={ui.muted}>({low.length})</span>
        </h2>
        {low.length === 0 ? (
          <p className={ui.muted}>Nobody is below {minPct}% in this period.</p>
        ) : (
          <StudentTable rows={low} min={minPct} />
        )}
      </section>

      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-3`}>All students ({report.students.length})</h2>
        <StudentTable rows={report.students} min={minPct} />
      </section>

      <section className={ui.card}>
        <details open={report.reasons.length > 0 && report.reasons.length <= 15}>
          <summary className="cursor-pointer">
            <h2 className={`${ui.h2} inline`}>
              Reasons <span className={ui.muted}>({report.reasons.length})</span>
            </h2>
            <span className={`${ui.muted} ml-2`}>recorded by teachers for absent, late or present students</span>
          </summary>
          {report.reasons.length === 0 ? (
            <p className={`${ui.muted} mt-3`}>
              No reasons recorded in this period. Teachers add one in &ldquo;Reason (optional)&rdquo; when marking a student on the
              Attendance page.
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th className={ui.th}>Date</th>
                    <th className={ui.th}>Student</th>
                    <th className={ui.th}>Batch</th>
                    <th className={ui.th}>Status</th>
                    <th className={ui.th}>Reason</th>
                    <th className={ui.th}>Marked by</th>
                  </tr>
                </thead>
                <tbody>
                  {report.reasons.slice(0, 300).map((x, i) => (
                    <tr key={i}>
                      <td className={`${ui.td} whitespace-nowrap`}>{shortDate(x.date)}</td>
                      <td className={ui.td}>
                        <Link href={`/admin/students/${x.student_id}`} className="underline">{x.name}</Link>
                        <span className={`${ui.muted} ml-2`}>#{x.roll_no}</span>
                      </td>
                      <td className={`${ui.td} text-xs`}>{x.batch}</td>
                      <td className={ui.td}>
                        <span className={`${chipBase} ${statusChip[x.status]}`}>
                          {statusSymbol[x.status]} {statusLabel[x.status]}
                        </span>
                      </td>
                      <td className={ui.td}>{x.reason}</td>
                      <td className={`${ui.td} text-xs`}>{x.by ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {report.reasons.length > 300 && (
                <p className={`${ui.muted} mt-2`}>Showing the newest 300. Download Excel for all {report.reasons.length}.</p>
              )}
            </div>
          )}
        </details>
      </section>

      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-3`}>By batch</h2>
        <table className={ui.table}>
          <thead>
            <tr>
              <th className={ui.th}>Batch</th>
              <th className={`${ui.th} text-right`}>Classes held</th>
              <th className={`${ui.th} text-right`}>Attendance</th>
            </tr>
          </thead>
          <tbody>
            {report.batches.map((b) => (
              <tr key={b.id}>
                <td className={ui.td}>
                  {b.name} <span className={`${ui.muted} block text-xs`}>{b.timings}</span>
                </td>
                <td className={`${ui.td} text-right tabular-nums`}>{b.held}</td>
                <td className={`${ui.td} text-right tabular-nums ${b.pct !== null && b.pct < minPct ? "text-red-600" : ""}`}>
                  {fmtPct(b.pct)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={`${ui.muted} mt-3`}>
          A class counts as held once anyone is marked for it. “Not marked” means a student has no record for a held class
          (e.g. before automatic absent marking was switched on) and counts as absent in the percentage.
        </p>
      </section>
    </div>
  );
}

function Tile({ label, value, sub, warn }: { label: string; value: string; sub?: string; warn?: boolean }) {
  return (
    <div className={ui.card}>
      <p className={ui.muted}>{label}</p>
      <p className={`mt-1 text-3xl font-semibold tabular-nums ${warn ? "text-red-600" : "text-zinc-900 dark:text-zinc-100"}`}>{value}</p>
      {sub && <p className={`${ui.muted} text-xs`}>{sub}</p>}
    </div>
  );
}

function StudentTable({ rows, min }: { rows: Report["students"]; min: number }) {
  return (
    <div className="overflow-x-auto">
      <table className={ui.table}>
        <thead>
          <tr>
            <th className={ui.th}>Student</th>
            <th className={ui.th}>Parent phone</th>
            <th className={ui.th}>Batches</th>
            <th className={`${ui.th} text-right`}>Classes</th>
            <th className={`${ui.th} text-right`}>Present</th>
            <th className={`${ui.th} text-right`}>Late</th>
            <th className={`${ui.th} text-right`}>Absent</th>
            <th className={`${ui.th} text-right`}>Attendance</th>
            <th className={`${ui.th} text-right`} title="Approved guest visits to other batches. Not part of the attendance %.">
              Additional
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td className={ui.td}>
                <Link href={`/admin/students/${s.id}`} className="underline">{s.name}</Link>
                <span className={`${ui.muted} ml-2`}>#{s.roll_no}</span>
              </td>
              <td className={`${ui.td} whitespace-nowrap tabular-nums`}>
                <a href={`tel:${s.parent_phone}`} className="underline decoration-zinc-300 underline-offset-2">
                  {formatPhone(s.parent_phone)}
                </a>
              </td>
              <td className={`${ui.td} text-xs`}>{s.batches.join(", ")}</td>
              <td className={`${ui.td} text-right tabular-nums`}>{s.held}</td>
              <td className={`${ui.td} text-right tabular-nums`}>{s.present}</td>
              <td className={`${ui.td} text-right tabular-nums`}>{s.late}</td>
              <td className={`${ui.td} text-right tabular-nums`}>
                {s.absent + s.unmarked}
                {s.unmarked > 0 && <span className={`${ui.muted} text-xs`}> ({s.unmarked} n/m)</span>}
              </td>
              <td className={`${ui.td} text-right font-medium tabular-nums ${s.pct !== null && s.pct < min ? "text-red-600" : ""}`}>
                {fmtPct(s.pct)}
              </td>
              <td className={`${ui.td} text-right tabular-nums`}>{s.extra || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One bar per day with classes; the dashed line is the "flag below" level. */
function TrendChart({ days, min }: { days: Report["days"]; min: number }) {
  if (days.length === 0) return <p className={ui.muted}>No classes held in this period.</p>;
  const W = 720, H = 200, padL = 36, padB = 28, padT = 8;
  const plotW = W - padL - 8, plotH = H - padB - padT;
  const step = plotW / days.length;
  const barW = Math.max(2, Math.min(28, step * 0.7));
  const y = (p: number) => padT + plotH - (p / 100) * plotH;
  const labelEvery = Math.ceil(days.length / 10);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Daily attendance percentage">
      {[0, 25, 50, 75, 100].map((t) => (
        <g key={t}>
          <line x1={padL} x2={W - 8} y1={y(t)} y2={y(t)} className="stroke-zinc-200 dark:stroke-zinc-800" />
          <text x={padL - 6} y={y(t) + 4} textAnchor="end" className="fill-zinc-500 text-[11px]">{t}%</text>
        </g>
      ))}
      <line x1={padL} x2={W - 8} y1={y(min)} y2={y(min)} strokeDasharray="4 4" className="stroke-red-400" />
      {days.map((d, i) => {
        const p = d.pct ?? 0;
        const x = padL + i * step + (step - barW) / 2;
        return (
          <g key={d.date}>
            <rect x={x} y={y(p)} width={barW} height={plotH - (y(p) - padT)} rx={2} className={p < min ? "fill-amber-500" : "fill-blue-600"}>
              <title>{`${shortDate(d.date)}: ${d.pct ?? 0}% (${d.marks} student-classes)`}</title>
            </rect>
            {i % labelEvery === 0 && (
              <text x={x + barW / 2} y={H - 8} textAnchor="middle" className="fill-zinc-500 text-[11px]">
                {shortDate(d.date)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

import Link from "next/link";
import { ui } from "@/components/ui";
import type { CentreSummary } from "@/lib/dashboard";

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);

/** Phase 9 (boss / director): the centres side by side. */
export function CentreCompare({ centres }: { centres: CentreSummary[] }) {
  return (
    <section aria-labelledby="centres-h">
      <h2 id="centres-h" className={`${ui.h2} mb-3`}>Centres side by side</h2>
      <div className="grid gap-4 md:grid-cols-2">
        {centres.map((c) => {
          const today = pct(c.todayAttended, c.todayMarked);
          const month = pct(c.monthAttended, c.monthMarked);
          return (
            <Link key={c.id} href={`/admin?centre=${c.id}`} className={`${ui.card} block border-t-4 border-blue-600 transition hover:-translate-y-0.5`}>
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-display text-xl font-extrabold text-zinc-900 dark:text-zinc-100">{c.name}</p>
                <span className="text-sm font-semibold text-blue-700 dark:text-blue-300">Open →</span>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-3">
                <Figure label="Students" value={String(c.students)} />
                <Figure label="Classes today" value={String(c.classesToday)} />
                <Figure label="Absent today" value={String(c.absentToday)} warn={c.absentToday > 0} />
                <Figure label="Today so far" value={today === null ? "—" : `${today}%`} warn={today !== null && today < 75} />
                <Figure label="Last 30 days" value={month === null ? "—" : `${month}%`} warn={month !== null && month < 75} />
                <Figure label="No teacher" value={String(c.noTeacher)} warn={c.noTeacher > 0} />
              </dl>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

function Figure({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div>
      <dt className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className={`font-display text-2xl font-extrabold tabular-nums ${warn ? "text-amber-600" : "text-zinc-900 dark:text-zinc-100"}`}>{value}</dd>
    </div>
  );
}

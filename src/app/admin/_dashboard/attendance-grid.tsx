import Link from "next/link";
import { ui } from "@/components/ui";
import { formatDate } from "@/lib/time";
import type { GridRow } from "@/lib/dashboard";

const shade = (pct: number) =>
  pct >= 90
    ? "bg-green-700 dark:bg-green-500"
    : pct >= 75
      ? "bg-green-400 dark:bg-green-700"
      : pct >= 60
        ? "bg-amber-400 dark:bg-amber-600"
        : "bg-red-500 dark:bg-red-600";

const LEGEND = [
  { cls: "bg-green-700 dark:bg-green-500", label: "90%+" },
  { cls: "bg-green-400 dark:bg-green-700", label: "75–89%" },
  { cls: "bg-amber-400 dark:bg-amber-600", label: "60–74%" },
  { cls: "bg-red-500 dark:bg-red-600", label: "below 60%" },
];

/** Phase 5: a register of the last 30 days. One row per batch, one square per day; dips stand out. */
export function AttendanceGrid({ rows, dates }: { rows: GridRow[]; dates: string[] }) {
  const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
  return (
    <section className={ui.card} aria-labelledby="grid-h">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="grid-h" className={ui.h2}>Last 30 days</h2>
        <span className={ui.muted}>Attendance per class. Hover or tap a square for the numbers.</span>
      </div>
      {rows.length === 0 ? (
        <p className={ui.muted}>No classes held in the last 30 days.</p>
      ) : (
        <>
          <div className="overflow-x-auto pb-1">
            <table className="border-separate border-spacing-[3px] text-xs">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 bg-white pr-2 dark:bg-zinc-900" />
                  {dates.map((d) => (
                    <th
                      key={d}
                      scope="col"
                      className={`w-4 text-center font-semibold tabular-nums ${weekday(d) === 0 ? "text-red-600" : "text-zinc-400"}`}
                    >
                      {Number(d.slice(8)) === 1 || d === dates[0] || weekday(d) === 1 ? Number(d.slice(8)) : ""}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <th scope="row" className="sticky left-0 z-10 max-w-44 truncate bg-white pr-2 text-left font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                      <Link href={`/admin/reports?batch=${r.id}`} className="hover:underline">{r.name}</Link>
                    </th>
                    {dates.map((d) => {
                      const c = r.cells[d];
                      if (!c || c.marked === 0) {
                        return <td key={d} className="size-4 rounded-[3px] bg-zinc-100 dark:bg-zinc-800/60" title={`${formatDate(d)} · no class`} />;
                      }
                      const pct = Math.round((c.attended / c.marked) * 100);
                      return (
                        <td
                          key={d}
                          className={`size-4 rounded-[3px] ${shade(pct)}`}
                          title={`${r.name} · ${formatDate(d)} · ${c.attended}/${c.marked} (${pct}%)`}
                        >
                          <span className="sr-only">{`${formatDate(d)}: ${pct}%`}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
            {LEGEND.map((l) => (
              <span key={l.label} className="flex items-center gap-1.5">
                <span className={`size-3 rounded-[3px] ${l.cls}`} aria-hidden="true" />
                {l.label}
              </span>
            ))}
            <span className="flex items-center gap-1.5">
              <span className="size-3 rounded-[3px] bg-zinc-100 dark:bg-zinc-800/60" aria-hidden="true" />
              no class
            </span>
            <span className="text-red-600">Red dates are Sundays</span>
          </div>
        </>
      )}
    </section>
  );
}

"use client";

import { useState } from "react";
import { ui } from "@/components/ui";
import { OpenCard } from "./report-card";

type S = { id: string; name: string; roll_no: string; pct: number | null };

const BANDS = [
  { key: "a", label: "90%+", test: (p: number) => p >= 90, cls: "bg-green-700", chip: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200" },
  { key: "b", label: "75–89%", test: (p: number) => p >= 75 && p < 90, cls: "bg-green-400", chip: "bg-green-50 text-green-800 dark:bg-green-950/60 dark:text-green-300" },
  { key: "c", label: "60–74%", test: (p: number) => p >= 60 && p < 75, cls: "bg-amber-500", chip: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" },
  { key: "d", label: "Below 60%", test: (p: number) => p < 60, cls: "bg-red-600", chip: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200" },
] as const;

/** Every student in one bar, split by attendance band. Tap a band to list its students. */
export function Bands({ students }: { students: S[] }) {
  const rated = students.filter((s): s is S & { pct: number } => s.pct !== null);
  const [open, setOpen] = useState<string | null>(null);
  if (rated.length === 0) return null;
  const groups = BANDS.map((b) => ({ ...b, list: rated.filter((s) => b.test(s.pct)).sort((x, y) => x.pct - y.pct) }));
  const chosen = groups.find((g) => g.key === open);
  return (
    <section className={ui.card} aria-labelledby="bands-h">
      <div className="mb-3 flex flex-wrap items-baseline gap-2">
        <h2 id="bands-h" className={ui.h2}>Students by attendance</h2>
        <span className={ui.muted}>{rated.length} students with classes in this period · tap a band</span>
      </div>
      <div className="flex h-10 overflow-hidden rounded-xl" role="group" aria-label="Attendance bands">
        {groups.map(
          (g) =>
            g.list.length > 0 && (
              <button
                key={g.key}
                type="button"
                onClick={() => setOpen(open === g.key ? null : g.key)}
                aria-pressed={open === g.key}
                title={`${g.label}: ${g.list.length}`}
                style={{ flexGrow: g.list.length }}
                className={`${g.cls} min-w-10 basis-0 text-sm font-bold text-white transition hover:brightness-110 ${open === g.key ? "ring-4 ring-blue-900/40 ring-inset dark:ring-white/40" : ""} ${open && open !== g.key ? "opacity-50" : ""}`}
              >
                {g.list.length}
              </button>
            ),
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {groups.map((g) => (
          <button
            key={g.key}
            type="button"
            onClick={() => setOpen(open === g.key ? null : g.key)}
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${g.chip} ${open === g.key ? "ring-2 ring-blue-700 dark:ring-blue-400" : ""}`}
          >
            {g.label} · {g.list.length}
          </button>
        ))}
      </div>
      {chosen && (
        <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {chosen.list.length === 0 && <li className={ui.muted}>Nobody in this band.</li>}
          {chosen.list.map((s) => (
            <li key={s.id} className="flex items-baseline justify-between gap-2">
              <span className="truncate">
                <OpenCard id={s.id} name={s.name} /> <span className="text-xs text-zinc-500">{s.roll_no}</span>
              </span>
              <span className="font-semibold tabular-nums">{s.pct}%</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

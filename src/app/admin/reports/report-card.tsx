"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ui } from "@/components/ui";
import type { CardMark, StudentCard } from "@/lib/report-insights";

type Ctx = { open: (id: string) => void };
const CardContext = createContext<Ctx>({ open: () => {} });

const RANK = { present: 0, late: 1, absent: 2, unmarked: -1 } as const;
const CELL = {
  present: "bg-green-600 text-white",
  late: "bg-amber-500 text-white",
  absent: "bg-red-600 text-white",
} as const;
const SYMBOL = { present: "✓", late: "L", absent: "✕" } as const;

/**
 * Report card: click a student's name anywhere in the report to open a side panel with their calendar, % per batch,
 * reasons, and buttons to call or WhatsApp the parent or download a one-page PDF for them.
 */
export function ReportCards({
  cards,
  period,
  from,
  to,
  institute,
  initialId = null,
  children,
}: {
  /** Open this student's card straight away (e.g. a link to a student's report). */
  initialId?: string | null;
  cards: StudentCard[];
  period: string;
  from: string;
  to: string;
  institute: string;
  children: ReactNode;
}) {
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const [id, setId] = useState<string | null>(initialId);
  const open = useCallback((x: string) => setId(x), []);
  const card = id ? byId.get(id) : undefined;
  return (
    <CardContext.Provider value={{ open }}>
      {children}
      {card && <Drawer card={card} period={period} from={from} to={to} institute={institute} onClose={() => setId(null)} />}
    </CardContext.Provider>
  );
}

/** Opens a student's report card from anywhere inside <ReportCards>. */
export function useReportCard() {
  return useContext(CardContext);
}

/** A student's name that opens their report card. */
export function OpenCard({ id, name }: { id: string; name: string }) {
  const { open } = useContext(CardContext);
  return (
    <button type="button" onClick={() => open(id)} className="text-left font-medium text-zinc-900 underline decoration-blue-300 underline-offset-2 hover:decoration-blue-600 dark:text-zinc-100">
      {name}
    </button>
  );
}

function Drawer({ card: c, period, from, to, institute, onClose }: { card: StudentCard; period: string; from: string; to: string; institute: string; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  const attended = c.present + c.late;
  const digits = c.parent_phone.replace(/\D/g, "");
  const message =
    c.held > 0
      ? `Dear parent, ${c.name}'s attendance at ${institute} for ${period}: ${attended} of ${c.held} classes attended (${c.pct ?? 0}%).`
      : `Dear parent, this is ${institute} about ${c.name}.`;
  const reasons = c.marks.filter((m) => m.note);

  return (
    <div className="fixed inset-0 z-50 print:hidden" role="dialog" aria-modal="true" aria-labelledby="card-title">
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-blue-950/40 backdrop-blur-[2px]" />
      <aside className="absolute inset-y-0 right-0 flex w-full flex-col overflow-y-auto bg-white shadow-2xl sm:max-w-lg dark:bg-zinc-900">
        <header className="bg-bookpattern sticky top-0 z-10 flex items-start gap-3 p-5 text-white">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold tracking-widest text-amber-300 uppercase">Report card · {period}</p>
            <h2 id="card-title" className="font-display mt-1 truncate text-2xl font-extrabold">{c.name}</h2>
            <p className="text-sm text-blue-100">Roll {c.roll_no}</p>
          </div>
          <button ref={close} type="button" onClick={onClose} className="flex size-10 items-center justify-center rounded-full text-xl hover:bg-white/10" aria-label="Close report card">
            ✕
          </button>
        </header>

        <div className="space-y-6 p-5">
          <div className="flex items-center gap-5">
            <div className={`font-display text-5xl font-extrabold tabular-nums ${c.pct !== null && c.pct < 75 ? "text-red-600" : "text-green-700 dark:text-green-400"}`}>
              {c.pct === null ? "—" : `${c.pct}%`}
            </div>
            <dl className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <dt className="text-zinc-500">Attended</dt>
              <dd className="font-semibold tabular-nums">{attended} of {c.held}</dd>
              <dt className="text-zinc-500">Late</dt>
              <dd className="font-semibold tabular-nums">{c.late}</dd>
              <dt className="text-zinc-500">Absent</dt>
              <dd className="font-semibold tabular-nums">{c.absent}</dd>
              <dt className="text-zinc-500">In a row now</dt>
              <dd className="font-semibold tabular-nums">{c.run} {c.run >= 5 ? "🔥" : ""}</dd>
              {c.extra > 0 && (
                <>
                  <dt className="text-zinc-500">Additional</dt>
                  <dd className="font-semibold tabular-nums">{c.extra}</dd>
                </>
              )}
            </dl>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <a href={`tel:${c.parent_phone}`} className={`${ui.buttonSecondary} px-2`}>📞 Call</a>
            <a href={`https://wa.me/${digits}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" className="flex min-h-11 items-center justify-center rounded-xl bg-green-600 px-2 text-sm font-semibold text-white hover:bg-green-700">
              WhatsApp
            </a>
            <a href={`/api/reports/student?student=${c.id}&from=${from}&to=${to}`} className={`${ui.button} px-2`}>⬇ PDF</a>
          </div>

          {c.batches.length > 0 && (
            <section>
              <h3 className="mb-2 font-semibold text-zinc-900 dark:text-zinc-100">By batch</h3>
              <ul className="space-y-2.5">
                {c.batches.map((b) => (
                  <li key={b.name}>
                    <div className="flex justify-between text-sm">
                      <span className="truncate">{b.name}</span>
                      <span className="font-semibold tabular-nums">{b.pct === null ? (b.held ? "drop-in" : "—") : `${b.pct}%`}</span>
                    </div>
                    {b.pct !== null && (
                      <span className="mt-1 block h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                        <span className={`block h-full rounded-full ${b.pct < 75 ? "bg-amber-500" : "bg-green-600"}`} style={{ width: `${b.pct}%` }} />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <Calendar marks={c.marks} />

          <section>
            <h3 className="mb-2 font-semibold text-zinc-900 dark:text-zinc-100">Reasons ({reasons.length})</h3>
            {reasons.length === 0 ? (
              <p className={ui.muted}>No reasons recorded in this period.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
                {reasons.map((m, i) => (
                  <li key={i} className="py-2">
                    <span className="text-zinc-500 tabular-nums">{fmt(m.date)}</span> · {m.batch} ·{" "}
                    <span className={m.mark === "absent" ? "text-red-600" : m.mark === "late" ? "text-amber-600" : "text-green-700"}>{m.mark}</span>
                    <span className="mt-0.5 block text-zinc-800 dark:text-zinc-200">&ldquo;{m.note}&rdquo;</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}

const fmt = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;

/** Month calendars for the period: each day shows the day's worst mark (absent beats late beats present). */
function Calendar({ marks }: { marks: CardMark[] }) {
  const days = new Map<string, CardMark[]>();
  for (const m of marks) if (m.mark !== "unmarked") days.set(m.date, [...(days.get(m.date) ?? []), m]);
  const months = [...new Set(marks.map((m) => m.date.slice(0, 7)))].sort().slice(-3);
  if (months.length === 0) return null;
  return (
    <section>
      <h3 className="mb-2 font-semibold text-zinc-900 dark:text-zinc-100">Calendar</h3>
      <div className="space-y-4">
        {months.map((ym) => {
          const [y, m] = ym.split("-").map(Number);
          const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
          const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
          return (
            <div key={ym}>
              <p className="mb-1 text-sm font-medium text-zinc-600 dark:text-zinc-400">
                {new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" })}
              </p>
              <div className="grid max-w-xs grid-cols-7 gap-1 text-center text-xs">
                {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                  <span key={i} className={`font-semibold ${i === 0 ? "text-red-500" : "text-zinc-400"}`}>{d}</span>
                ))}
                {Array.from({ length: first }, (_, i) => <span key={`b${i}`} />)}
                {Array.from({ length: count }, (_, i) => {
                  const date = `${ym}-${String(i + 1).padStart(2, "0")}`;
                  const list = days.get(date);
                  if (!list) return <span key={date} className="flex aspect-square items-center justify-center rounded-md text-zinc-400">{i + 1}</span>;
                  const worst = list.reduce((a, b) => (RANK[b.mark] > RANK[a.mark] ? b : a)).mark as keyof typeof CELL;
                  return (
                    <span
                      key={date}
                      title={list.map((x) => `${x.batch}: ${x.mark}${x.note ? ` (${x.note})` : ""}`).join("\n")}
                      className={`flex aspect-square flex-col items-center justify-center rounded-md leading-none font-semibold ${CELL[worst]}`}
                    >
                      <span className="text-[10px] opacity-80">{i + 1}</span>
                      <span aria-label={worst}>{SYMBOL[worst]}</span>
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

import Link from "next/link";
import { formatTime, toMinutes } from "@/lib/time";

export type TimelineBatch = {
  id: string;
  name: string;
  start_time: string;
  end_time: string;
  present: number;
  late: number;
  absent: number;
  total: number;
  /** live = check-in open now (see isOpenAt); off = holiday or cancelled. */
  state: "upcoming" | "live" | "done" | "off";
  offLabel?: string;
};

const DEFAULT_FROM = 8 * 60;
const DEFAULT_TO = 20 * 60;

/**
 * Today's classes laid out on a clock, with a red line at the current time. Overlapping classes go on separate rows.
 * Colour is never the only signal: every block also says what happened ("2 absent", "QR live", "Holiday").
 */
export function DayTimeline({ batches, nowMinutes }: { batches: TimelineBatch[]; nowMinutes: number }) {
  if (batches.length === 0) return null;

  // Whole hours that cover 8 AM–8 PM and every class.
  const from = Math.min(DEFAULT_FROM, Math.floor(Math.min(...batches.map((b) => toMinutes(b.start_time))) / 60) * 60);
  const to = Math.max(DEFAULT_TO, Math.ceil(Math.max(...batches.map((b) => toMinutes(b.end_time))) / 60) * 60);
  const span = to - from;
  const pct = (m: number) => ((m - from) / span) * 100;
  const hours = Array.from({ length: span / 60 }, (_, i) => from + i * 60);

  // Greedy row assignment so overlapping classes don't cover each other.
  const sorted = [...batches].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const rowEnds: number[] = [];
  const placed = sorted.map((b) => {
    const start = toMinutes(b.start_time);
    let row = rowEnds.findIndex((end) => end <= start);
    if (row === -1) row = rowEnds.push(0) - 1;
    rowEnds[row] = toMinutes(b.end_time);
    return { ...b, row };
  });
  const rows = Math.max(1, rowEnds.length);
  const ROW_H = 58;

  const showNow = nowMinutes >= from && nowMinutes <= to;
  const nowLabel = formatTime(`${String(Math.floor(nowMinutes / 60)).padStart(2, "0")}:${String(nowMinutes % 60).padStart(2, "0")}`).replace(/ (AM|PM)$/, "");

  return (
    <div className="overflow-x-auto pb-1">
      <div className="relative min-w-[760px] pt-7">
        <div className="absolute top-0 right-0 left-0 h-5 text-[11px] font-semibold text-zinc-500" aria-hidden="true">
          {hours.map((h) => (
            <span key={h} className="absolute" style={{ left: `${pct(h)}%` }}>
              {formatTime(`${String(h / 60).padStart(2, "0")}:00`).replace(":00", "")}
            </span>
          ))}
        </div>
        <div
          className="relative rounded-xl bg-zinc-50 dark:bg-zinc-950"
          style={{
            height: rows * ROW_H + 16,
            backgroundImage: `repeating-linear-gradient(90deg, rgb(15 42 92 / 0.08) 0 1px, transparent 1px ${100 / (span / 60)}%)`,
          }}
        >
          <ol aria-label="Today's classes">
            {placed.map((b) => {
              const left = pct(toMinutes(b.start_time));
              const width = pct(toMinutes(b.end_time)) - left;
              const attended = b.present + b.late;
              const { box, detail } = look(b, attended);
              return (
                <li key={b.id} className="absolute" style={{ left: `${left}%`, width: `${width}%`, top: 8 + b.row * ROW_H, height: ROW_H - 10 }}>
                  <Link
                    href={`/admin/today?batch=${b.id}`}
                    title={`${b.name} · ${formatTime(b.start_time)}–${formatTime(b.end_time)} · ${detail}`}
                    className={`relative flex h-full flex-col justify-center overflow-hidden rounded-lg px-2.5 text-xs leading-tight transition hover:-translate-y-0.5 ${box}`}
                  >
                    <span className="truncate font-bold">{b.name}</span>
                    <span className="truncate">{detail}</span>
                    {/* Fills up as students check in. */}
                    {(b.state === "live" || b.state === "done") && b.total > 0 && (
                      <span aria-hidden="true" className="absolute right-0 bottom-0 left-0 h-1 bg-black/10 dark:bg-white/10">
                        <span
                          className={`block h-full transition-[width] duration-700 ${b.state === "live" ? "bg-green-400" : "bg-current opacity-50"}`}
                          style={{ width: `${Math.min(100, (attended / b.total) * 100)}%` }}
                        />
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ol>
          {showNow && (
            <>
              <div aria-hidden="true" className="absolute -top-2 -bottom-1 w-0.5 bg-red-600" style={{ left: `${pct(nowMinutes)}%` }} />
              <div
                className="absolute -top-7 -translate-x-1/2 rounded-md bg-red-600 px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums"
                style={{ left: `${pct(nowMinutes)}%` }}
              >
                <span className="sr-only">Now </span>
                {nowLabel}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function look(b: TimelineBatch, attended: number): { box: string; detail: string } {
  const count = `${attended}/${b.total}`;
  switch (b.state) {
    case "off":
      return {
        box: "border-[1.5px] border-dashed border-zinc-300 bg-white text-zinc-500 line-through dark:bg-zinc-900",
        detail: b.offLabel ?? "Cancelled",
      };
    case "upcoming":
      return {
        box: "border-[1.5px] border-dashed border-zinc-400 bg-white text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300",
        detail: formatTime(b.start_time),
      };
    case "live":
      return {
        box: "bg-blue-900 text-white shadow-[0_8px_18px_-8px_rgb(15_42_92/0.6)] dark:bg-blue-600",
        detail: `QR live · ${count}`,
      };
    case "done":
      if (b.absent > 0) return { box: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200", detail: `${count} · ${b.absent} absent` };
      if (b.late > 0) return { box: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200", detail: `${count} · ${b.late} late` };
      return { box: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200", detail: `${count} ✓` };
  }
}

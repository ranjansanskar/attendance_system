import type { Mark, Report } from "@/lib/reports";

/** "November 2026" for a whole month, else "1 Dec – 5 Dec 2026". */
export function periodLabel(from: string, to: string): string {
  const d = (s: string, o: Intl.DateTimeFormatOptions) => new Date(`${s}T12:00:00Z`).toLocaleDateString("en-IN", { ...o, timeZone: "UTC" });
  const lastDay = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)), 0)).getUTCDate();
  if (from.slice(0, 7) === to.slice(0, 7) && from.endsWith("-01") && Number(to.slice(8)) === lastDay) return d(from, { month: "long", year: "numeric" });
  if (from === to) return d(from, { day: "numeric", month: "short", year: "numeric" });
  return `${d(from, { day: "numeric", month: "short" })} – ${d(to, { day: "numeric", month: "short", year: "numeric" })}`;
}

/** The period of the same length just before this one. */
export function previousPeriod(from: string, to: string) {
  const day = 86_400_000;
  const len = Math.round((Date.parse(to) - Date.parse(from)) / day) + 1;
  const prevTo = new Date(Date.parse(from) - day).toISOString().slice(0, 10);
  const prevFrom = new Date(Date.parse(from) - len * day).toISOString().slice(0, 10);
  return { prevFrom, prevTo, len };
}

/** One readable paragraph about the period, to read at a glance or forward. */
export function summarySentence(r: Report, prev: Report | null, opts: { from: string; to: string; minPct: number; scopeLabel: string }): string {
  const parts: string[] = [];
  const label = periodLabel(opts.from, opts.to);
  if (r.totals.pct === null) return `${label} (${opts.scopeLabel}): no classes held yet.`;
  let first = `${label} (${opts.scopeLabel}): ${r.totals.pct}% attendance`;
  if (prev?.totals.pct != null) {
    const diff = Math.round((r.totals.pct - prev.totals.pct) * 10) / 10;
    const { len } = previousPeriod(opts.from, opts.to);
    first += diff === 0 ? `, the same as the ${len} days before` : `, ${diff > 0 ? "▲ up" : "▼ down"} ${Math.abs(diff)} points on the ${len} days before`;
  }
  parts.push(first + ".");
  const held = r.batches.filter((b) => b.pct !== null && b.held >= 2);
  if (held.length > 1) {
    const sorted = [...held].sort((a, b) => a.pct! - b.pct!);
    const low = sorted[0];
    const high = sorted[sorted.length - 1];
    parts.push(`Best: ${high.name} at ${high.pct}%. Lowest: ${low.name} at ${low.pct}%.`);
  }
  const below = r.students.filter((s) => s.pct !== null && s.pct < opts.minPct).length;
  parts.push(below ? `${below} student${below === 1 ? " is" : "s are"} below ${opts.minPct}%.` : `Nobody is below ${opts.minPct}%.`);
  return parts.join(" ");
}

export type CardMark = { date: string; batch: string; mark: Mark; note?: string };
export type StudentCard = {
  id: string;
  name: string;
  roll_no: string;
  parent_phone: string;
  pct: number | null;
  held: number;
  present: number;
  late: number;
  absent: number;
  extra: number;
  batches: { name: string; pct: number | null; held: number }[];
  marks: CardMark[];
  /** Classes attended in a row up to the latest one in the period. */
  run: number;
};

/** Everything the student report card needs, from the report already built. */
export function studentCards(r: Report): StudentCard[] {
  const byId = new Map<string, StudentCard>();
  for (const s of r.students) {
    byId.set(s.id, {
      id: s.id,
      name: s.name,
      roll_no: s.roll_no,
      parent_phone: s.parent_phone,
      pct: s.pct,
      held: s.held,
      present: s.present,
      late: s.late,
      absent: s.absent + s.unmarked,
      extra: s.extra,
      batches: [],
      marks: [],
      run: 0,
    });
  }
  for (const reg of r.registers) {
    for (const row of reg.rows) {
      const c = byId.get(row.id);
      if (!c) continue;
      c.batches.push({ name: reg.batch.name, pct: row.pct, held: reg.dates.length });
      for (const d of reg.dates) c.marks.push({ date: d, batch: reg.batch.name, mark: row.cells[d], ...(row.notes[d] ? { note: row.notes[d] } : {}) });
    }
  }
  for (const c of byId.values()) {
    c.marks.sort((a, b) => a.date.localeCompare(b.date) || a.batch.localeCompare(b.batch));
    const counted = c.marks.filter((m) => m.mark !== "unmarked" && c.batches.find((b) => b.name === m.batch)?.pct !== null);
    let run = 0;
    for (let i = counted.length - 1; i >= 0 && (counted[i].mark === "present" || counted[i].mark === "late"); i--) run++;
    c.run = run;
  }
  return [...byId.values()];
}

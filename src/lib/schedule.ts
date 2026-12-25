import { formatTime, WEEKDAYS } from "@/lib/time";

/**
 * A batch's timetable: one or more rules, each weekday in at most one rule.
 * e.g. Wed & Fri 16:00–17:00 and Sun 08:30–09:30.
 */
export type ScheduleRule = { days: number[]; start_time: string; end_time: string };
export type Schedule = ScheduleRule[];

/** The rule that applies on a weekday (0 = Sunday), or null if the batch doesn't meet that day. */
export function ruleFor(schedule: Schedule, weekday: number): ScheduleRule | null {
  return schedule.find((r) => r.days.includes(weekday)) ?? null;
}

/**
 * A class with its own timing on one date (from batch_sessions): a rescheduled class or an extra class.
 * It replaces the weekly timetable for that batch on that date.
 */
export type ClassOverride = {
  start_time: string;
  end_time: string;
  kind: "moved" | "extra";
  /** For a moved class: the date it was originally on (same date = only the time changed). */
  moved_from: string | null;
};
/** Overrides for one date, keyed by batch id. */
export type DayOverrides = Map<string, ClassOverride>;

/** Short label for a changed class, e.g. "Extra class", "Moved from 24 Dec", "Time changed". */
export function overrideLabel(o: ClassOverride, date: string): string {
  if (o.kind === "extra") return "Extra class";
  if (!o.moved_from || o.moved_from === date) return "Time changed";
  const d = new Date(`${o.moved_from}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  return `Moved from ${d}`;
}

/** The timing a batch runs at on a date: that date's override if any, else the weekly rule for its weekday. */
export function timingFor(
  batch: { id?: string; schedule: Schedule },
  weekday: number,
  overrides?: DayOverrides,
): { start_time: string; end_time: string; override: ClassOverride | null } | null {
  const o = batch.id ? overrides?.get(batch.id) : undefined;
  if (o) return { start_time: o.start_time, end_time: o.end_time, override: o };
  const rule = ruleFor(batch.schedule, weekday);
  return rule ? { start_time: rule.start_time, end_time: rule.end_time, override: null } : null;
}

/** A batch as it runs on one day: the batch fields plus that day's start/end time (override first). */
export function onDay<B extends { id?: string; schedule: Schedule }>(batch: B, weekday: number, overrides?: DayOverrides) {
  const t = timingFor(batch, weekday, overrides);
  return t ? { ...batch, start_time: t.start_time, end_time: t.end_time, override: t.override } : null;
}

/**
 * All batches meeting on a day, with that day's times, earliest first.
 * Pass the date's overrides (loadOverrides) so rescheduled and extra classes are included.
 */
export function batchesOnDay<B extends { id?: string; schedule: Schedule }>(batches: B[], weekday: number, overrides?: DayOverrides) {
  return batches
    .map((b) => onDay(b, weekday, overrides))
    .filter((b): b is B & { start_time: string; end_time: string; override: ClassOverride | null } => b !== null)
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
}

function dayList(days: number[]): string {
  if (days.length === 7) return "Every day";
  return WEEKDAYS.filter((d) => days.includes(d.value))
    .map((d) => d.short)
    .join(", ");
}

/** "Wed, Fri 4:00 PM–5:00 PM · Sun 8:30 AM–9:30 AM" */
export function formatSchedule(schedule: Schedule): string {
  return schedule
    .map((r) => `${dayList(r.days)} ${formatTime(r.start_time)}–${formatTime(r.end_time)}`)
    .join(" · ");
}

/** Earliest start time across rules, for sorting batch lists. */
export function firstStart(schedule: Schedule): string {
  return schedule.map((r) => r.start_time).sort()[0] ?? "99:99";
}

/**
 * Checks a schedule from a form: at least one rule, each with days and a valid time range,
 * and no weekday in two rules. Returns an error message or null.
 */
export function scheduleError(schedule: Schedule): string | null {
  if (schedule.length === 0) return "Add at least one timing.";
  const seen = new Set<number>();
  for (const [i, r] of schedule.entries()) {
    const n = schedule.length > 1 ? ` (timing ${i + 1})` : "";
    if (r.days.length === 0) return `Pick at least one day${n}.`;
    if (!/^\d{2}:\d{2}$/.test(r.start_time) || !/^\d{2}:\d{2}$/.test(r.end_time)) return `Enter start and end times${n}.`;
    if (r.end_time <= r.start_time) return `End time must be after start time${n}.`;
    for (const d of r.days) {
      if (seen.has(d)) {
        const name = WEEKDAYS.find((w) => w.value === d)?.short ?? d;
        return `${name} is in two timings. Each day can have only one timing per batch.`;
      }
      seen.add(d);
    }
  }
  return null;
}

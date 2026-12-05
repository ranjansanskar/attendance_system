"use client";

import { DateInput } from "@/components/date-input";
import { useMemo, useState } from "react";
import { chipBase, statusChip, statusLabel, statusSymbol, ui } from "@/components/ui";
import type { ReasonRow } from "@/lib/reports";
import { REASON_LABEL, reasonGroup, type ReasonGroup } from "@/lib/reason-category";
import { OpenCard } from "./report-card";

const SHOW = 300;
const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Reasons list with a date and a student search, filtered instantly in the browser. */
export function ReasonsTable({ reasons, from, to }: { reasons: ReasonRow[]; from: string; to: string }) {
  const [date, setDate] = useState("");
  const [student, setStudent] = useState("");
  const [group, setGroup] = useState<ReasonGroup | "">("");
  const groupOf = useMemo(() => reasons.map((r) => reasonGroup(r.reason)), [reasons]);
  const groups = useMemo(() => {
    const c = new Map<ReasonGroup, number>();
    for (const g of groupOf) c.set(g, (c.get(g) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => (a[0] === "other" ? 1 : b[0] === "other" ? -1 : b[1] - a[1]));
  }, [groupOf]);

  const students = useMemo(
    () => [...new Map(reasons.map((r) => [r.student_id, `${r.name} · ${r.roll_no}`])).values()].sort(),
    [reasons],
  );
  const q = student.trim().toLowerCase();
  const shown = reasons.filter(
    (r, i) =>
      (!group || groupOf[i] === group) &&
      (!date || r.date === date) &&
      (!q || r.name.toLowerCase().includes(q) || r.roll_no.toLowerCase().includes(q) || `${r.name} · ${r.roll_no}`.toLowerCase() === q),
  );
  const filtered = !!date || !!q || !!group;

  return (
    <div className="mt-3 space-y-3">
      {groups.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Reasons by kind">
          {groups.map(([g, n]) => (
            <button
              key={g}
              type="button"
              aria-pressed={group === g}
              onClick={() => setGroup(group === g ? "" : g)}
              className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${
                group === g
                  ? "bg-blue-900 text-white dark:bg-blue-600"
                  : "bg-zinc-100 text-zinc-800 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
              }`}
            >
              {REASON_LABEL[g]} <span className="tabular-nums opacity-75">{n}</span>
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className={ui.label} htmlFor="reason-date">Date</label>
          <DateInput
            id="reason-date"
            value={date}
            min={from}
            max={to}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="min-w-56 flex-1 sm:max-w-sm">
          <label className={ui.label} htmlFor="reason-student">Student</label>
          <input
            id="reason-student"
            type="search"
            list="reason-students"
            className={ui.input}
            placeholder="Name or roll number"
            value={student}
            onChange={(e) => setStudent(e.target.value)}
          />
          <datalist id="reason-students">
            {students.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        {filtered && (
          <button
            type="button"
            className={ui.buttonSecondary}
            onClick={() => {
              setDate("");
              setStudent("");
              setGroup("");
            }}
          >
            Clear
          </button>
        )}
        <p className={`${ui.muted} pb-2.5`} aria-live="polite">
          {filtered ? `${shown.length} of ${reasons.length}` : `${reasons.length} reason${reasons.length === 1 ? "" : "s"}`}
        </p>
      </div>

      {shown.length === 0 ? (
        <p className={ui.muted}>No reasons match{date ? ` on ${shortDate(date)}` : ""}{q ? ` for “${student.trim()}”` : ""}.</p>
      ) : (
        <div className="overflow-x-auto">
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
              {shown.slice(0, SHOW).map((x, i) => (
                <tr key={`${x.date}-${x.student_id}-${x.batch}-${i}`}>
                  <td className={`${ui.td} whitespace-nowrap`}>{shortDate(x.date)}</td>
                  <td className={ui.td}>
                    <OpenCard id={x.student_id} name={x.name} />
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
          {shown.length > SHOW && (
            <p className={`${ui.muted} mt-2`}>
              Showing the newest {SHOW} of {shown.length}. Narrow the search, or download Excel for all of them.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

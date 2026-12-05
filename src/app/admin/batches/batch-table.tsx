"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ui } from "@/components/ui";
import { SearchSelect } from "@/components/search-select";

export type BatchListRow = {
  id: string;
  name: string;
  subject: string | null;
  centre: string | null;
  timings: string;
  teachers: string[];
  students: number;
  active: boolean;
};

const NONE = "__none__";
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Batch list with a search box and centre / teacher filters (all in the browser; the list is small). */
export function BatchTable({ rows, showCentre, isAdmin }: { rows: BatchListRow[]; showCentre: boolean; isAdmin: boolean }) {
  const [query, setQuery] = useState("");
  const [centre, setCentre] = useState("");
  const [teacher, setTeacher] = useState("");

  const centres = useMemo(() => [...new Set(rows.map((r) => r.centre).filter((c): c is string => !!c))].sort(), [rows]);
  const teachers = useMemo(() => [...new Set(rows.flatMap((r) => r.teachers))].sort((a, b) => a.localeCompare(b)), [rows]);
  const anyWithoutTeacher = rows.some((r) => r.teachers.length === 0);

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return rows.filter((r) => {
      if (centre && r.centre !== centre) return false;
      if (teacher === NONE ? r.teachers.length > 0 : teacher && !r.teachers.includes(teacher)) return false;
      if (!words.length) return true;
      const hay = `${r.name} ${r.subject ?? ""} ${r.centre ?? ""} ${r.teachers.join(" ")}`.toLowerCase();
      const hayClean = clean(hay);
      return words.every((w) => hay.includes(w) || (clean(w) && hayClean.includes(clean(w))));
    });
  }, [rows, query, centre, teacher]);

  const filtering = !!(query.trim() || centre || teacher);

  return (
    <div className="space-y-4">
      <div className={`grid gap-3 ${showCentre ? "sm:grid-cols-[2fr_1fr_1fr]" : "sm:grid-cols-[2fr_1fr]"}`}>
        <div>
          <label className={ui.label} htmlFor="batch-search">Search</label>
          <input
            id="batch-search"
            type="search"
            className={ui.input}
            placeholder="Batch, subject or teacher…"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {showCentre && (
          <div>
            <label className={ui.label} htmlFor="batch-centre">Centre</label>
            <SearchSelect
              id="batch-centre"
              value={centre}
              onChange={setCentre}
              options={[{ value: "", label: "All centres" }, ...centres.map((c) => ({ value: c, label: c }))]}
            />
          </div>
        )}
        <div>
          <label className={ui.label} htmlFor="batch-teacher">Teacher</label>
          <SearchSelect
            id="batch-teacher"
            value={teacher}
            onChange={setTeacher}
            options={[
              { value: "", label: "All teachers" },
              ...teachers.map((t) => ({ value: t, label: t })),
              ...(isAdmin && anyWithoutTeacher ? [{ value: NONE, label: "No teacher yet" }] : []),
            ]}
          />
        </div>
      </div>

      <p className={ui.muted} aria-live="polite">
        {filtering ? `${shown.length} of ${rows.length} batches` : `${rows.length} batches`}
        {filtering && (
          <button
            type="button"
            className="ml-3 font-semibold text-blue-700 underline dark:text-blue-300"
            onClick={() => {
              setQuery("");
              setCentre("");
              setTeacher("");
            }}
          >
            Clear filters
          </button>
        )}
      </p>

      {shown.length === 0 ? (
        <p className={ui.muted}>No batch matches these filters.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={ui.table}>
            <thead>
              <tr>
                <th className={ui.th}>Name</th>
                {showCentre && <th className={ui.th}>Centre</th>}
                <th className={ui.th}>Timings</th>
                <th className={ui.th}>Teachers</th>
                <th className={ui.th}>Students</th>
                <th className={ui.th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((b) => (
                <tr key={b.id} className={b.active ? "" : "opacity-50"}>
                  <td className={ui.td}>
                    <Link className="font-medium underline" href={`/admin/batches/${b.id}`}>{b.name}</Link>
                    {b.subject && <span className={`${ui.muted} ml-2`}>{b.subject}</span>}
                  </td>
                  {showCentre && <td className={ui.td}>{b.centre ?? "—"}</td>}
                  <td className={ui.td}>{b.timings}</td>
                  <td className={ui.td}>
                    {b.teachers.length ? (
                      b.teachers.join(", ")
                    ) : isAdmin ? (
                      <span className="font-semibold text-amber-700 dark:text-amber-300">None yet</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className={ui.td}>{b.students}</td>
                  <td className={ui.td}>{b.active ? "Active" : "Inactive"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

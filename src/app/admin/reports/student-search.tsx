"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ui } from "@/components/ui";
import { formatPhone } from "@/lib/phone";
import type { Report } from "@/lib/reports";
import { OpenCard, useReportCard } from "./report-card";
import { matchesSearch } from "@/lib/search";

const fmtPct = (p: number | null) => (p === null ? "—" : `${p}%`);
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

type Findable = { name: string; roll_no: string; parent_phone?: string; batches?: string[] };
type Tokens = Record<string, string[]>;

/**
 * Name (every word), roll number, parent phone, or one of their batches by name or timing ("4pm", "mon");
 * dots, spaces and capitals don't matter.
 */
function matches(s: Findable, q: string, tokens: Tokens = {}) {
  if (s.batches?.some((b) => matchesSearch(q, { text: b, tokens: tokens[b] }))) return true;
  const t = q.trim().toLowerCase();
  const words = t.split(/\s+/);
  const qc = clean(t);
  const name = s.name.toLowerCase();
  if (words.every((w) => name.includes(w))) return true;
  if (qc.length >= 2 && clean(s.roll_no).includes(qc)) return true;
  const digits = t.replace(/\D/g, "");
  return digits.length >= 4 && !!s.parent_phone && s.parent_phone.includes(digits);
}

type Hit = { id: string; name: string; roll_no: string; pct: number | null; batches: string[]; parent_phone: string };

/** Search box at the top of the report: type a name or roll number, pick a student, their report card opens. */
export function StudentFinder({ students, min, batchTokens }: { students: Hit[]; min: number; batchTokens?: Tokens }) {
  const { open } = useReportCard();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [show, setShow] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const hits = useMemo(() => (q.trim() ? students.filter((s) => matches(s, q, batchTokens)).slice(0, 8) : []), [q, students, batchTokens]);

  // "/" jumps to the search box (when not typing somewhere else).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const pick = (h: Hit) => {
    open(h.id);
    setQ("");
    setShow(false);
  };

  return (
    <div className="relative print:hidden">
      <label htmlFor="find-student" className="sr-only">Find a student</label>
      <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-lg text-zinc-400">🔍</span>
      <input
        ref={input}
        id="find-student"
        type="search"
        autoComplete="off"
        role="combobox"
        aria-expanded={show && hits.length > 0}
        aria-controls={listId}
        aria-activedescendant={show && hits[active] ? `${listId}-${active}` : undefined}
        placeholder={`Find a student in this report (${students.length})… name, roll no., phone, batch or time`}
        className="min-h-13 w-full rounded-2xl bg-white py-3 pr-12 pl-12 text-base text-zinc-900 shadow-[0_0_0_1.5px_rgb(15_42_92/0.15),0_6px_18px_-10px_rgb(15_42_92/0.35)] outline-none placeholder:text-zinc-400 focus:shadow-[0_0_0_2px_rgb(30_75_168),0_6px_18px_-10px_rgb(15_42_92/0.35)] dark:bg-zinc-900 dark:text-zinc-100 dark:shadow-[0_0_0_1.5px_rgb(255_255_255/0.15)]"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setShow(true);
        }}
        onFocus={() => setShow(true)}
        onBlur={() => setTimeout(() => setShow(false), 150)}
        onKeyDown={(e) => {
          if (!hits.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, hits.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(hits[active]);
          } else if (e.key === "Escape") setShow(false);
        }}
      />
      <kbd className="absolute top-1/2 right-4 hidden -translate-y-1/2 rounded-md border border-zinc-300 px-1.5 text-xs text-zinc-500 sm:block dark:border-zinc-700">/</kbd>
      {show && q.trim() && (
        <ul id={listId} role="listbox" className="absolute z-30 mt-2 w-full overflow-hidden rounded-2xl bg-white py-1 shadow-[0_0_0_1px_rgb(15_42_92/0.12),0_18px_40px_-12px_rgb(15_42_92/0.4)] dark:bg-zinc-900">
          {hits.length === 0 ? (
            <li className="px-4 py-3 text-sm text-zinc-500">No student in this report matches &ldquo;{q.trim()}&rdquo;. Try &ldquo;All batches&rdquo; or a longer period.</li>
          ) : (
            hits.map((h, i) => (
              <li
                key={h.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(h)}
                onMouseEnter={() => setActive(i)}
                className={`flex cursor-pointer items-center gap-3 px-4 py-2.5 ${i === active ? "bg-blue-50 dark:bg-blue-950" : ""}`}
              >
                <span className="min-w-0 flex-1">
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">{h.name}</span>
                  <span className="ml-2 text-sm text-zinc-500">{h.roll_no}</span>
                  <span className="block truncate text-xs text-zinc-500">{h.batches.join(", ")}</span>
                </span>
                <span className={`font-display text-lg font-extrabold tabular-nums ${h.pct !== null && h.pct < min ? "text-red-600" : "text-green-700 dark:text-green-400"}`}>
                  {fmtPct(h.pct)}
                </span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

export function StudentTable({
  rows: all,
  min,
  searchable = false,
  batchTokens,
}: {
  rows: Report["students"];
  min: number;
  searchable?: boolean;
  batchTokens?: Tokens;
}) {
  const [q, setQ] = useState("");
  const rows = q.trim() ? all.filter((s) => matches(s, q, batchTokens)) : all;
  return (
    <>
    {searchable && (
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="Search students in this list"
          className={`${ui.input} max-w-sm`}
          placeholder="Name, roll number, phone, batch or time (e.g. 4pm)…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {q.trim() && <span className={ui.muted} aria-live="polite">{rows.length} of {all.length}</span>}
      </div>
    )}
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
                <OpenCard id={s.id} name={s.name} />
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
    </>
  );
}

"use client";

import { useId, useMemo, useRef, useState } from "react";
import { ui } from "@/components/ui";

export type PickStudent = { id: string; name: string; roll_no: string; batches: string };

const MAX_SHOWN = 8;
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Type a name or roll number, pick from the matches. Sends the chosen student's id as `name`.
 * Roll numbers match ignoring dots and spaces (AEMB.STIB1201C = AEMBSTIB1201C).
 */
export function StudentSearch({ students, name, label }: { students: PickStudent[]; name: string; label: string }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<PickStudent | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const inputId = useId();

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const qc = clean(q);
    const words = q.split(/\s+/);
    return students
      .filter((s) => {
        const n = s.name.toLowerCase();
        const b = s.batches.toLowerCase();
        return (
          words.every((w) => n.includes(w)) ||
          (qc.length >= 2 && clean(s.roll_no).includes(qc)) ||
          (qc.length >= 2 && words.every((w) => b.includes(w) || clean(b).includes(clean(w))))
        );
      })
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name))
      .slice(0, MAX_SHOWN);
  }, [query, students]);

  const choose = (s: PickStudent) => {
    setPicked(s);
    setQuery(`${s.name} · ${s.roll_no}`);
    setOpen(false);
    input.current?.setCustomValidity("");
  };

  return (
    <div className="relative">
      <label className={ui.label} htmlFor={inputId}>{label}</label>
      <input type="hidden" name={name} value={picked?.id ?? ""} />
      <input
        ref={input}
        id={inputId}
        type="search"
        className={ui.input}
        placeholder="Type a name, roll number or batch…"
        autoComplete="off"
        role="combobox"
        aria-expanded={open && matches.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        required
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPicked(null);
          setOpen(true);
          setActive(0);
          e.target.setCustomValidity(e.target.value ? "Choose a student from the list." : "");
        }}
        onFocus={() => query && !picked && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || matches.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, matches.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            choose(matches[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {open && query.trim() && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-80 w-full overflow-auto rounded-xl bg-white py-1 shadow-[0_0_0_1px_rgb(15_42_92/0.12),0_12px_28px_-8px_rgb(15_42_92/0.3)] dark:bg-zinc-900"
        >
          {matches.length === 0 ? (
            <li className="px-3.5 py-2.5 text-sm text-zinc-500">No student matches &ldquo;{query.trim()}&rdquo;.</li>
          ) : (
            matches.map((s, i) => (
              <li
                key={s.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(s)}
                onMouseEnter={() => setActive(i)}
                className={`cursor-pointer px-3.5 py-2 ${i === active ? "bg-blue-50 dark:bg-blue-950" : ""}`}
              >
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{s.name}</span>
                <span className="ml-2 text-sm text-zinc-500">{s.roll_no}</span>
                {s.batches && <span className="block truncate text-xs text-zinc-500">{s.batches}</span>}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

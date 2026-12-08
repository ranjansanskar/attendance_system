"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { ui } from "@/components/ui";
import { SearchSelect } from "@/components/search-select";

type BatchOpt = { id: string; name: string; centre_id: string | null };
type CentreOpt = { id: string; name: string };

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Student list filters: search (name, roll number, batch name or timing such as "4pm"), centre,
 * batch (type to find it, or pick from the list), inactive. Everything applies straight away;
 * the search box a moment after you stop typing.
 */
export function StudentFilters({
  batches,
  centres,
  q,
  batch,
  centre,
  inactive,
}: {
  batches: BatchOpt[];
  centres: CentreOpt[] | null;
  q: string;
  batch: string;
  centre: string;
  inactive: boolean;
}) {
  const router = useRouter();
  const path = usePathname();
  const [text, setText] = useState(q);
  const [showInactive, setShowInactive] = useState(inactive);
  const [pending, start] = useTransition();
  const box = useRef<HTMLInputElement>(null);

  const go = (next: { q?: string; batch?: string; centre?: string; inactive?: boolean }, replace = false) => {
    const v = { q: text, batch, centre, inactive: showInactive, ...next };
    const p = new URLSearchParams();
    if (v.q.trim()) p.set("q", v.q.trim());
    if (v.centre) p.set("centre", v.centre);
    if (v.batch) p.set("batch", v.batch);
    if (v.inactive) p.set("inactive", "1");
    const url = p.size ? `${path}?${p}` : path;
    start(() => (replace ? router.replace(url, { scroll: false }) : router.push(url, { scroll: false })));
  };

  // Search as you type: run the search 350 ms after the last key.
  useEffect(() => {
    if (text.trim() === q.trim()) return;
    const t = setTimeout(() => go({ q: text }, true), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  // Back / forward or "Clear" changed the search: show it in the box (unless you're typing in it).
  useEffect(() => {
    if (document.activeElement !== box.current) setText(q);
  }, [q]);

  const inCentre = centre ? batches.filter((b) => b.centre_id === centre) : batches;
  const filtering = !!(q || batch || centre || inactive);

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        go({});
      }}
    >
      <div className="min-w-48 flex-1">
        <label className={ui.label} htmlFor="student-q">
          Search {pending && <span className="ml-1 font-normal text-zinc-500" aria-live="polite">searching…</span>}
        </label>
        <input
          ref={box}
          id="student-q"
          type="search"
          autoComplete="off"
          className={ui.input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Name, roll number, batch or timing (e.g. 4pm)"
        />
      </div>
      {centres && centres.length > 1 && (
        <div>
          <label className={ui.label} htmlFor="student-centre">Centre</label>
          <SearchSelect
            id="student-centre"
            value={centre}
            onChange={(c) => {
              // Keep the chosen batch only if it belongs to the new centre.
              const keep = batches.find((b) => b.id === batch && (!c || b.centre_id === c));
              go({ centre: c, batch: keep ? batch : "" });
            }}
            options={[{ value: "", label: "All centres" }, ...centres.map((c) => ({ value: c.id, label: c.name }))]}
          />
        </div>
      )}
      <BatchPicker batches={inCentre} value={batch} onPick={(id) => go({ batch: id })} />
      <label className="flex min-h-11 items-center gap-1.5 text-sm text-zinc-700 dark:text-zinc-300">
        <input
          type="checkbox"
          checked={showInactive}
          onChange={(e) => {
            setShowInactive(e.target.checked);
            go({ inactive: e.target.checked });
          }}
        />{" "}
        Show inactive
      </label>
      {filtering && (
        <button
          type="button"
          className="min-h-11 px-1 text-sm font-semibold text-blue-700 underline dark:text-blue-300"
          onClick={() => {
            setShowInactive(false);
            start(() => router.push(path, { scroll: false }));
          }}
        >
          Clear
        </button>
      )}
    </form>
  );
}

/** A batch box you can type into to find a batch, or open to pick from the whole list. */
function BatchPicker({ batches, value, onPick }: { batches: BatchOpt[]; value: string; onPick: (id: string) => void }) {
  const current = batches.find((b) => b.id === value);
  const [text, setText] = useState(current?.name ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);

  const typed = text !== (current?.name ?? "");
  const options = useMemo(() => {
    const words = typed ? text.toLowerCase().split(/\s+/).filter(Boolean) : [];
    const list = batches
      .filter((b) => words.every((w) => b.name.toLowerCase().includes(w) || (clean(w) && clean(b.name).includes(clean(w)))))
      .sort((a, b) => a.name.localeCompare(b.name));
    return [{ id: "", name: "All batches", centre_id: null }, ...list];
  }, [batches, text, typed]);

  const pick = (b: BatchOpt) => {
    setText(b.id ? b.name : "");
    setOpen(false);
    input.current?.blur();
    if (b.id !== value) onPick(b.id);
  };

  return (
    <div className="relative min-w-56">
      <label className={ui.label} htmlFor={inputId}>Batch</label>
      <input
        ref={input}
        id={inputId}
        className={`${ui.input} pr-9`}
        placeholder="All batches"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && options[active] ? `${listId}-${active}` : undefined}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setOpen(true);
          setActive(e.target.value ? 1 : 0);
        }}
        onFocus={(e) => {
          e.target.select();
          setOpen(true);
          setActive(0);
        }}
        onBlur={() =>
          setTimeout(() => {
            setOpen(false);
            setText(current?.name ?? "");
          }, 150)
        }
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && open) {
            e.preventDefault();
            if (options[active]) pick(options[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      <span aria-hidden="true" className="pointer-events-none absolute right-3 bottom-3.5 text-xs text-zinc-500">▼</span>
      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 mt-1 max-h-80 w-full min-w-64 overflow-auto rounded-xl bg-white py-1 shadow-[0_0_0_1px_rgb(15_42_92/0.12),0_12px_28px_-8px_rgb(15_42_92/0.3)] dark:bg-zinc-900"
        >
          {options.length === 1 && typed ? (
            <li className="px-3.5 py-2.5 text-sm text-zinc-500">No batch matches &ldquo;{text.trim()}&rdquo;.</li>
          ) : null}
          {options.map((b, i) => (
            <li
              key={b.id || "all"}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={b.id === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(b)}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3.5 py-2 text-sm ${i === active ? "bg-blue-50 dark:bg-blue-950" : ""} ${
                b.id === value ? "font-semibold text-blue-700 dark:text-blue-300" : "text-zinc-800 dark:text-zinc-200"
              } ${b.id ? "" : "text-zinc-500"}`}
            >
              {b.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

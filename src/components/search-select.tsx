"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ui } from "@/components/ui";

export type SelectOption = { value: string; label: string; group?: string | null; hint?: string };

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * A dropdown you can also type into: click to see every option, or type to narrow the list
 * ("xii acc" finds "XII Accounts B1 (I)"). Works like a <select> in forms (a hidden input carries `name`),
 * or controlled with `value` + `onChange`.
 */
export function SearchSelect({
  options,
  name,
  value,
  defaultValue = "",
  onChange,
  id,
  placeholder = "Choose…",
  required,
  disabled,
  className = ui.input,
  listClassName = "",
  "aria-label": ariaLabel,
  submitOnChange = false,
}: {
  options: SelectOption[];
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  id?: string;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  listClassName?: string;
  "aria-label"?: string;
  /** Submit the surrounding form as soon as something is picked (for filter bars). */
  submitOnChange?: boolean;
}) {
  const [own, setOwn] = useState(defaultValue);
  const current = value !== undefined ? value : own;
  const selected = options.find((o) => o.value === current);
  const [text, setText] = useState(selected?.label ?? "");
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(0);
  const autoId = useId();
  const inputId = id ?? autoId;
  const listId = `${inputId}-list`;
  const input = useRef<HTMLInputElement>(null);
  const hidden = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // Show the chosen option's label whenever the value changes from outside.
  useEffect(() => {
    if (!open) setText(selected?.label ?? "");
  }, [selected?.label, open]);

  const shown = useMemo(() => {
    if (!typed || !text.trim()) return options;
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    return options.filter((o) => {
      const hay = `${o.label} ${o.group ?? ""} ${o.hint ?? ""}`.toLowerCase();
      const hayClean = clean(hay);
      return words.every((w) => hay.includes(w) || (clean(w) && hayClean.includes(clean(w))));
    });
  }, [options, text, typed]);

  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const choose = (o: SelectOption) => {
    setOwn(o.value);
    setText(o.label);
    setTyped(false);
    setOpen(false);
    input.current?.setCustomValidity("");
    if (o.value !== current) {
      onChange?.(o.value);
      if (submitOnChange) {
        if (hidden.current) hidden.current.value = o.value;
        hidden.current?.form?.requestSubmit();
      }
    }
  };

  const openList = () => {
    if (disabled) return;
    setTyped(false);
    setOpen(true);
    setActive(Math.max(0, options.findIndex((o) => o.value === current)));
  };

  // Group headings, in the order groups first appear.
  let lastGroup: string | null | undefined;

  return (
    <div className="relative">
      {name && <input ref={hidden} type="hidden" name={name} value={current} />}
      <input
        ref={input}
        id={inputId}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        required={required && !current}
        placeholder={selected?.label ?? placeholder}
        className={`${className} cursor-pointer pr-9 text-left`}
        value={text}
        onClick={() => !open && openList()}
        onFocus={(e) => {
          e.target.select();
          openList();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setTyped(true);
          setOpen(true);
          setActive(0);
        }}
        onBlur={() =>
          setTimeout(() => {
            setOpen(false);
            setTyped(false);
            setText(options.find((o) => o.value === (value !== undefined ? value : hidden.current?.value ?? own))?.label ?? selected?.label ?? "");
          }, 150)
        }
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!open) openList();
            else setActive((a) => Math.min(a + 1, shown.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            if (open && shown[active]) {
              e.preventDefault();
              choose(shown[active]);
            }
          } else if (e.key === "Escape") {
            setOpen(false);
            setText(selected?.label ?? "");
          } else if (e.key === "Tab" && open && typed && shown.length === 1) {
            choose(shown[0]);
          }
        }}
      />
      <span aria-hidden="true" className={`pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[10px] opacity-60 transition ${open ? "rotate-180" : ""}`}>
        ▼
      </span>
      {open && (
        <ul
          ref={list}
          id={listId}
          role="listbox"
          className={`absolute z-40 mt-1 max-h-72 w-full min-w-56 overflow-auto rounded-xl bg-white py-1 text-sm text-zinc-900 shadow-[0_0_0_1px_rgb(15_42_92/0.12),0_12px_28px_-8px_rgb(15_42_92/0.3)] dark:bg-zinc-900 dark:text-zinc-100 ${listClassName}`}
        >
          {shown.length === 0 && <li className="px-3.5 py-2.5 text-zinc-500">No match for &ldquo;{text.trim()}&rdquo;.</li>}
          {shown.map((o, i) => {
            const heading = o.group && o.group !== lastGroup ? o.group : null;
            lastGroup = o.group;
            return (
              <li key={`${o.value}-${i}`} role="presentation">
                {heading && <p className="px-3.5 pt-2 pb-1 text-xs font-semibold tracking-wide text-zinc-500 uppercase">{heading}</p>}
                <div
                  id={`${listId}-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={o.value === current}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(o)}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-center justify-between gap-3 px-3.5 py-2 ${i === active ? "bg-blue-50 dark:bg-blue-950" : ""} ${
                    o.value === current ? "font-semibold text-blue-700 dark:text-blue-300" : ""
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block truncate">{o.label}</span>
                    {o.hint && <span className="block truncate text-xs font-normal text-zinc-500">{o.hint}</span>}
                  </span>
                  {o.value === current && <span aria-hidden="true">✓</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

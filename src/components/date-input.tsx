"use client";

import { useRef, useState, type InputHTMLAttributes } from "react";
import { ui } from "@/components/ui";

const show = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v.slice(8)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : "");

/**
 * A date field that always reads DD/MM/YYYY (Indian format), whatever language the browser is set to.
 * Underneath it is a normal date input (value YYYY-MM-DD), so forms and the device's calendar picker work as before.
 */
export function DateInput({ className = ui.input, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  const ref = useRef<HTMLInputElement>(null);
  const [own, setOwn] = useState(String(props.defaultValue ?? ""));
  const value = props.value !== undefined ? String(props.value) : own;

  const open = () => {
    try {
      ref.current?.showPicker();
    } catch {
      ref.current?.focus();
    }
  };

  return (
    <div className="relative">
      <input
        {...props}
        ref={ref}
        type="date"
        onChange={(e) => {
          setOwn(e.target.value);
          props.onChange?.(e);
        }}
        onClick={(e) => {
          open();
          props.onClick?.(e);
        }}
        // The real input sits on top (so taps and keyboard reach it) but its own text is hidden.
        className={`${className} absolute inset-0 cursor-pointer text-transparent caret-transparent opacity-0`}
      />
      <div aria-hidden="true" className={`${className} pointer-events-none flex items-center justify-between gap-2`}>
        <span className={value ? "tabular-nums" : "text-zinc-400"}>{show(value) || "DD/MM/YYYY"}</span>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0 text-zinc-500">
          <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
        </svg>
      </div>
    </div>
  );
}

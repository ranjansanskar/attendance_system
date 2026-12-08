"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useTransition, type ReactNode } from "react";

/**
 * A GET filter form that applies itself: a date picked or a number typed reloads the page with the new
 * filters (no "Show" button needed). Pair search dropdowns with `submitOnChange`. Navigates in the app
 * (no full reload) and dims while loading.
 */
export function AutoSubmitForm({ children, className = "" }: { children: ReactNode; className?: string }) {
  const router = useRouter();
  const path = usePathname();
  const form = useRef<HTMLFormElement>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const el = form.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => el.requestSubmit(), ms);
    };
    const onChange = (e: Event) => {
      const t = e.target as HTMLInputElement;
      if (t.type === "date") {
        // Only full, sensible dates (typing a year digit by digit passes through "0002").
        if (/^(19|20)\d{2}-\d{2}-\d{2}$/.test(t.value)) later(250);
      } else if (t.type === "number" || t.type === "checkbox") later(t.type === "number" ? 0 : 150);
    };
    const onInput = (e: Event) => {
      const t = e.target as HTMLInputElement;
      if (t.type === "number" && t.value && t.checkValidity()) later(700);
    };
    el.addEventListener("change", onChange);
    el.addEventListener("input", onInput);
    return () => {
      clearTimeout(timer);
      el.removeEventListener("change", onChange);
      el.removeEventListener("input", onInput);
    };
  }, []);

  return (
    <form
      ref={form}
      aria-busy={pending}
      className={`${className} transition-opacity ${pending ? "opacity-60" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        const p = new URLSearchParams();
        for (const [k, v] of new FormData(e.currentTarget)) if (typeof v === "string" && v !== "") p.set(k, v);
        start(() => router.push(p.size ? `${path}?${p}` : path, { scroll: false }));
      }}
    >
      {children}
    </form>
  );
}

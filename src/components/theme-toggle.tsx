"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/*
 * Light / dark mode. Until someone picks, the app follows the device setting. The choice is remembered on this
 * device (localStorage "theme"). The script in layout.tsx applies it before the page paints, so there is no flash.
 */

const KEY = "theme";

/** Runs in <head> before anything renders. Keep it small and dependency-free. */
export const themeScript = `(function(){try{var t=localStorage.getItem("${KEY}");var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);document.documentElement.style.colorScheme=d?"dark":"light"}catch(e){}})()`;

function apply(dark: boolean) {
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

export function ThemeToggle({ className = "" }: { className?: string }) {
  const [dark, setDark] = useState<boolean | null>(null);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
    // Follow the device while the person hasn't chosen.
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(KEY);
      } catch {}
      if (saved !== "light" && saved !== "dark") {
        apply(mq.matches);
        setDark(mq.matches);
      }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const toggle = () => {
    const next = !document.documentElement.classList.contains("dark");
    apply(next);
    setDark(next);
    try {
      localStorage.setItem(KEY, next ? "dark" : "light");
    } catch {}
  };

  const label = dark ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label} className={className}>
      {/* Before hydration we don't know the mode: show nothing rather than the wrong icon. */}
      {dark === null ? null : dark ? <Sun /> : <Moon />}
    </button>
  );
}

/** For the sign-in pages, which have no header of their own. */
export function FloatingThemeToggle() {
  const path = usePathname();
  if (!["/", "/login", "/s/login"].includes(path)) return null;
  return (
    <ThemeToggle className="fixed top-3 right-3 z-40 flex size-11 items-center justify-center rounded-full bg-white/90 text-blue-950 shadow-[0_0_0_1px_rgb(15_42_92/0.12),0_6px_16px_-6px_rgb(15_42_92/0.35)] backdrop-blur transition hover:bg-white dark:bg-zinc-900/90 dark:text-zinc-100 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.12)] dark:hover:bg-zinc-800" />
  );
}

function Sun() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
    </svg>
  );
}

function Moon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </svg>
  );
}

"use client";

import { useEffect } from "react";
import { ui } from "@/components/ui";

/** Prints the report page. Folded sections (Reasons) are opened first so they print too. */
export function PrintButton() {
  useEffect(() => {
    const opened: HTMLDetailsElement[] = [];
    let wasDark = false;
    const before = () => {
      // Always print on white, even in dark mode.
      wasDark = document.documentElement.classList.contains("dark");
      document.documentElement.classList.remove("dark");
      document.querySelectorAll("details:not([open])").forEach((d) => {
        (d as HTMLDetailsElement).open = true;
        opened.push(d as HTMLDetailsElement);
      });
    };
    const after = () => {
      if (wasDark) document.documentElement.classList.add("dark");
      opened.forEach((d) => (d.open = false));
      opened.length = 0;
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  return (
    <button type="button" onClick={() => window.print()} className={ui.buttonSecondary}>
      🖨 Print
    </button>
  );
}

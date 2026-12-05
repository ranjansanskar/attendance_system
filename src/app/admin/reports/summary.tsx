"use client";

import { useState } from "react";

/** The period in one paragraph, with a Copy button for forwarding it on WhatsApp. */
export function Summary({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-start gap-3 rounded-2xl border-l-4 border-amber-500 bg-amber-50 px-4 py-3 dark:bg-amber-950/30">
      <p className="flex-1 text-[15px] leading-relaxed text-zinc-800 dark:text-zinc-100">{text}</p>
      <button
        type="button"
        className="shrink-0 rounded-lg px-2.5 py-1 text-sm font-semibold text-amber-800 underline hover:bg-amber-100 print:hidden dark:text-amber-200 dark:hover:bg-amber-900/40"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {}
        }}
      >
        {copied ? "Copied ✓" : "Copy"}
      </button>
    </div>
  );
}

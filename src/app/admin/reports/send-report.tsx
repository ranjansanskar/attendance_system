"use client";

import { useState, useTransition } from "react";
import { ui } from "@/components/ui";
import { sendReportToParents, type SendReportResult } from "./report-actions";

/** Admins: WhatsApp each parent their child's attendance for this report's period. */
export function SendReport({
  filters,
  count,
  sample,
  blocked,
}: {
  filters: { from: string; to: string; batch: string | null; centre: string | null };
  count: number;
  sample: string | null;
  blocked: string | null;
}) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SendReportResult | null>(null);
  return (
    <section className={`${ui.card} space-y-3 print:hidden`} aria-labelledby="send-h">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 id="send-h" className={ui.h2}>Send this report to parents</h2>
        <span className={ui.muted}>one WhatsApp per student with classes in this period ({count})</span>
      </div>
      {sample && (
        <div className="max-w-xl rounded-2xl rounded-tl-sm bg-green-50 px-4 py-3 text-sm text-zinc-800 shadow-[0_1px_0_rgb(0_0_0/0.06)] dark:bg-green-950/40 dark:text-zinc-100">
          <p className="mb-1 text-xs font-semibold text-green-800 dark:text-green-300">Example message</p>
          {sample}
        </div>
      )}
      {blocked ? (
        <p className="rounded-xl bg-amber-100 px-3.5 py-2.5 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">{blocked.replace(", so no message was sent", "")}</p>
      ) : (
        <button
          type="button"
          className={ui.button}
          disabled={pending || count === 0}
          onClick={() => {
            if (!confirm(`WhatsApp the attendance report to the parents of ${count} student${count === 1 ? "" : "s"}?`)) return;
            start(async () => setResult(await sendReportToParents(filters)));
          }}
        >
          {pending ? "Queueing…" : `Send to ${count} parent${count === 1 ? "" : "s"}`}
        </button>
      )}
      {result && <p className={result.error ? ui.error : ui.success}>{result.error ?? result.ok}</p>}
      <p className={ui.muted}>
        Uses the WhatsApp template <code>attendance_report</code>. Sending the same period again doesn&apos;t send twice. Progress shows on the Alerts page.
      </p>
    </section>
  );
}

import Link from "next/link";
import { ui } from "@/components/ui";
import { formatTime } from "@/lib/time";
import type { TodayBatch } from "@/lib/dashboard";

const CHIP: Record<TodayBatch["state"], { text: string; cls: string }> = {
  live: { text: "Check-in open", cls: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200" },
  upcoming: { text: "Later today", cls: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300" },
  done: { text: "Finished", cls: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200" },
  off: { text: "Off", cls: "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400" },
};

/** Phase 9 (teachers): big cards for their classes today, each with one-tap Mark attendance. */
export function TeacherClasses({ batches }: { batches: TodayBatch[] }) {
  return (
    <section aria-labelledby="mine-h">
      <h2 id="mine-h" className={`${ui.h2} mb-3`}>My classes today</h2>
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {batches.map((b) => {
          const chip = b.state === "off" ? { ...CHIP.off, text: b.offLabel ?? "Off" } : CHIP[b.state];
          const attended = b.present + b.late;
          return (
            <li key={b.id} className={`${ui.card} flex flex-col gap-3 ${b.state === "live" ? "shadow-[0_0_0_2px_rgb(30_75_168/0.7)]" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-display truncate text-lg font-extrabold text-zinc-900 dark:text-zinc-100">{b.name}</p>
                  <p className={ui.muted}>
                    {formatTime(b.start_time)} – {formatTime(b.end_time)}
                    {b.changeLabel && <span className="font-semibold text-amber-700 dark:text-amber-400"> · {b.changeLabel}</span>}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${chip.cls}`}>{chip.text}</span>
              </div>
              {b.state !== "off" && b.state !== "upcoming" && (
                <div>
                  <p className="text-sm">
                    <b className="text-green-700 dark:text-green-400">{attended}</b> of {b.total} in
                    {b.late > 0 && <span className="text-amber-600"> · {b.late} late</span>}
                    {b.absent > 0 && <span className="text-red-600"> · {b.absent} absent</span>}
                  </p>
                  <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <span className="block h-full rounded-full bg-green-500" style={{ width: `${b.total ? Math.min(100, (attended / b.total) * 100) : 0}%` }} />
                  </span>
                </div>
              )}
              {b.state === "off" && b.note && <p className={ui.muted}>{b.note}</p>}
              {b.state !== "off" && (
                <div className="mt-auto flex gap-2">
                  <Link href={`/admin/today?batch=${b.id}`} className={`${ui.button} flex-1`}>Mark attendance</Link>
                  {b.state === "live" && (
                    <a href={`/kiosk?batch=${b.id}`} target="_blank" rel="noreferrer" className={ui.buttonSecondary}>
                      QR
                    </a>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

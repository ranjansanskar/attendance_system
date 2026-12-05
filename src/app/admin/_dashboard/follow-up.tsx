import Link from "next/link";
import { ui } from "@/components/ui";
import { formatPhone } from "@/lib/phone";
import { ABSENT_RUN, LOW_PCT, type FollowUp } from "@/lib/dashboard";

const MAX = 8;

/** Phase 4: students to call today: absent several classes running, or below 75% over the last 30 days. */
export function FollowUps({ students }: { students: FollowUp[] }) {
  return (
    <section className={ui.card} aria-labelledby="follow-h" id="follow-up">
      <div className="mb-1 flex flex-wrap items-baseline gap-2">
        <h2 id="follow-h" className={ui.h2}>Students to follow up</h2>
        <span className={ui.muted}>
          {ABSENT_RUN}+ absences in a row, or below {LOW_PCT}% in the last 30 days
        </span>
      </div>
      {students.length === 0 ? (
        <p className={`${ui.muted} py-2`}>No one right now. Everyone is coming regularly.</p>
      ) : (
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
          {students.slice(0, MAX).map((s) => {
            const digits = s.parent_phone.replace(/\D/g, "");
            return (
              <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <div className="min-w-48 flex-1">
                  <Link href={`/admin/students/${s.id}`} className="font-semibold text-zinc-900 underline dark:text-zinc-100">
                    {s.name}
                  </Link>
                  <span className={`${ui.muted} ml-1.5`}>{s.roll_no}</span>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {s.absentRun >= ABSENT_RUN && (
                      <span className="rounded-md bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-800 dark:bg-red-950 dark:text-red-200">
                        {s.absentRun} absent in a row
                      </span>
                    )}
                    {s.pct !== null && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${
                          s.pct < LOW_PCT ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200" : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                        }`}
                      >
                        {s.pct}% of {s.held}
                      </span>
                    )}
                    <span className="truncate text-xs text-zinc-500">{s.batches.join(", ")}</span>
                  </span>
                </div>
                <div className="flex gap-2">
                  <a href={`tel:${s.parent_phone}`} className={`${ui.buttonSecondary} min-h-9 px-3 py-1.5 text-sm`} title={formatPhone(s.parent_phone)}>
                    📞 Call parent
                  </a>
                  <a
                    href={`https://wa.me/${digits}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-h-9 items-center rounded-xl bg-green-600 px-3 text-sm font-semibold text-white transition hover:bg-green-700"
                  >
                    WhatsApp
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {students.length > MAX && (
        <p className={`${ui.muted} mt-2`}>
          + {students.length - MAX} more. See everyone in <Link href="/admin/reports" className="underline">Reports</Link>.
        </p>
      )}
    </section>
  );
}

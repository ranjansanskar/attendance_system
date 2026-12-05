import Link from "next/link";
import { formatTime, toMinutes } from "@/lib/time";
import type { TodayBatch } from "@/lib/dashboard";
import { Ring } from "./ring";

const left = (end: string, now: number) => {
  const m = toMinutes(end) - now;
  if (m <= 0) return "ending now";
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min left` : `${m} min left`;
};
const until = (start: string, now: number) => {
  const m = toMinutes(start) - now;
  return m >= 60 ? `in ${Math.floor(m / 60)} h ${m % 60} min` : `in ${m} min`;
};

/** Phase 1: what's happening right now, in the kiosk's chalkboard style. */
export function NowBanner({ today, dropIn, nowMin }: { today: TodayBatch[]; dropIn: TodayBatch[]; nowMin: number }) {
  const live = today.filter((b) => b.state === "live");
  const next = today.find((b) => b.state === "upcoming");
  const openDropIns = dropIn.filter((b) => b.state === "live");
  // Many classes at once (e.g. 5 PM): smaller cards so the banner doesn't push everything down.
  const compact = live.length > 2;

  return (
    <section className="bg-chalkboard overflow-hidden rounded-2xl p-5 text-white shadow-[0_18px_40px_-18px_rgb(15_42_92/0.7)]" aria-label="Now">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-2 text-sm font-semibold tracking-[0.12em] text-amber-300 uppercase">
          {live.length > 0 && <span className="size-2 animate-pulse rounded-full bg-green-400" aria-hidden="true" />}
          {live.length > 0 ? "Now in class" : "Right now"}
        </span>
        {openDropIns.map((d) => (
          <Link
            key={d.id}
            href={`/admin/today?batch=${d.id}`}
            className="ml-auto rounded-full border border-white/20 bg-white/[0.06] px-3 py-1 text-xs font-semibold text-blue-100 hover:bg-white/10"
          >
            {d.name} open · {d.present + d.late} visit{d.present + d.late === 1 ? "" : "s"} today
          </Link>
        ))}
      </div>

      {live.length === 0 ? (
        <div className="mt-3">
          {next ? (
            <>
              <p className="font-display text-2xl font-extrabold">
                Next: {next.name} <span className="text-amber-300">{until(next.start_time, nowMin)}</span>
              </p>
              <p className="mt-1 text-blue-100">
                {formatTime(next.start_time)} – {formatTime(next.end_time)} · {next.total} students · check-in opens 15 min before
              </p>
            </>
          ) : (
            <p className="font-display text-2xl font-extrabold">
              {today.some((b) => b.state === "done") ? "Today's classes are over ✓" : "No classes running right now"}
            </p>
          )}
        </div>
      ) : (
        <ul className={`mt-4 grid gap-3 ${live.length > 1 ? "lg:grid-cols-2" : ""} ${live.length > 2 ? "2xl:grid-cols-3" : ""}`}>
          {live.map((b) => (
            <li key={b.id} className={`flex flex-wrap items-center rounded-xl border border-white/10 bg-white/[0.06] ${compact ? "gap-3 p-3" : "gap-4 p-4"}`}>
              <Ring value={b.present + b.late} total={b.total} size={compact ? 64 : 88} />
              <div className="min-w-40 flex-1">
                <p className={`font-display leading-tight font-extrabold ${compact ? "text-lg" : "text-xl"}`}>{b.name}</p>
                <p className="mt-0.5 text-sm text-blue-100">
                  {formatTime(b.start_time)} – {formatTime(b.end_time)} · <span className="font-semibold text-amber-300">{left(b.end_time, nowMin)}</span>
                </p>
                {b.late > 0 && <p className="text-xs text-blue-200">{b.late} late</p>}
              </div>
              <div className="flex w-full gap-2 sm:w-auto sm:flex-col">
                <a
                  href={`/kiosk?batch=${b.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-10 flex-1 items-center justify-center rounded-xl bg-amber-500 px-3.5 text-sm font-bold text-blue-950 transition hover:bg-amber-400"
                >
                  Open kiosk QR
                </a>
                <Link
                  href={`/admin/today?batch=${b.id}`}
                  className="flex min-h-10 flex-1 items-center justify-center rounded-xl border-[1.5px] border-white/25 px-3.5 text-sm font-semibold transition hover:bg-white/10"
                >
                  Mark attendance
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

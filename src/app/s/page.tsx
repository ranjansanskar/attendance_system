import Link from "next/link";
import { requireStudent } from "@/lib/student-session";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatClockIST, formatTime, nowIST } from "@/lib/time";
import { chipBase, statusChip, statusLabel, statusSymbol, ui } from "@/components/ui";
import { Logo } from "@/components/logo";
import { batchesOnDay, type Schedule } from "@/lib/schedule";
import { attendanceStreak } from "@/lib/streak";
import { studentSignOut } from "./actions";

export const dynamic = "force-dynamic";

type Status = "present" | "late" | "absent";
type Rec = {
  status: Status;
  checked_in_at: string | null;
  batch_sessions: { session_date: string; batches: { name: string } };
};

// When a student has two classes on one day, the register shows the worse of the two.
const RANK: Record<Status, number> = { present: 0, late: 1, absent: 2 };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export default async function StudentHome() {
  const { student } = await requireStudent();
  const db = createAdminClient();
  const { date, weekday } = nowIST();
  const monthStart = `${date.slice(0, 7)}-01`;

  const [{ data: batchRows }, { data: records }, streak, { data: guestRows }] = await Promise.all([
    db
      .from("student_batches")
      .select("batches!inner(id, name, schedule, active)")
      .eq("student_id", student.id)
      .eq("batches.active", true),
    db
      .from("attendance")
      .select("status, checked_in_at, batch_sessions!inner(session_date, batches(name))")
      .eq("student_id", student.id)
      .gte("batch_sessions.session_date", monthStart)
      .is("guest_status", null) // own classes only; guest visits are listed separately
      .order("created_at", { ascending: false }),
    attendanceStreak(db, student.id),
    db
      .from("attendance")
      .select("guest_status, batch_sessions!inner(session_date, batches(name))")
      .eq("student_id", student.id)
      .not("guest_status", "is", null)
      .gte("batch_sessions.session_date", monthStart)
      .order("created_at", { ascending: false }),
  ]);
  const extras = (guestRows ?? []) as unknown as {
    guest_status: "approved" | "pending" | "rejected";
    batch_sessions: { session_date: string; batches: { name: string } };
  }[];
  const extraCount = extras.filter((e) => e.guest_status === "approved").length;

  const todays = batchesOnDay(
    ((batchRows ?? []) as unknown as { batches: { name: string; schedule: Schedule } }[]).map((r) => r.batches),
    weekday,
  );

  const recs = (records ?? []) as unknown as Rec[];
  const attended = recs.filter((r) => r.status !== "absent").length;
  const pct = recs.length ? Math.round((attended / recs.length) * 100) : null;
  const todayRecs = new Map(
    recs.filter((r) => r.batch_sessions.session_date === date).map((r) => [r.batch_sessions.batches.name, r]),
  );

  // Month register: one cell per day, Sunday first.
  const [y, m, d] = date.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const byDay = new Map<number, Status>();
  for (const r of recs) {
    const day = Number(r.batch_sessions.session_date.slice(8));
    const prev = byDay.get(day);
    if (!prev || RANK[r.status] > RANK[prev]) byDay.set(day, r.status);
  }
  const cells: ({ day: number; status?: Status; future: boolean } | null)[] = [
    ...Array<null>(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => ({ day: i + 1, status: byDay.get(i + 1), future: i + 1 > d })),
  ];

  const firstName = student.name.split(" ")[0];
  const next = todays.find((b) => !todayRecs.has(b.name)) ?? todays[0];

  return (
    <main className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <Logo width={128} />
        <form action={studentSignOut}>
          <button className="min-h-11 px-2 text-sm font-medium text-zinc-600 underline dark:text-zinc-400">Log out</button>
        </form>
      </header>

      <div>
        <p className={ui.muted}>Namaste,</p>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">{firstName}</h1>
        <p className={`${ui.muted} mt-0.5`}>Roll no {student.roll_no}</p>
      </div>

      <section className="space-y-4 rounded-3xl bg-blue-900 p-5 text-white shadow-[0_16px_30px_-14px_rgb(15_42_92/0.55)] dark:bg-zinc-900 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08)]">
        {next ? (
          <div>
            <p className="text-xs font-bold tracking-widest text-amber-300 uppercase">Today · {formatTime(next.start_time)}</p>
            <p className="font-display mt-1 text-2xl leading-tight font-extrabold">{next.name}</p>
          </div>
        ) : (
          <div>
            <p className="text-xs font-bold tracking-widest text-amber-300 uppercase">Today</p>
            <p className="font-display mt-1 text-2xl leading-tight font-extrabold">No class today</p>
          </div>
        )}
        <Link href="/s/scan" className={`${ui.buttonAccent} w-full py-4 text-lg`}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="7" height="7" rx="1" />
            <rect x="14" y="3" width="7" height="7" rx="1" />
            <rect x="3" y="14" width="7" height="7" rx="1" />
            <path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3" />
          </svg>
          Scan QR to check in
        </Link>
        {todays.length > 0 && (
          <ul className="space-y-2 border-t border-white/15 pt-3">
            {todays.map((b) => {
              const r = todayRecs.get(b.name);
              return (
                <li key={b.name} className="flex items-center justify-between gap-2 text-sm">
                  <span>
                    <span className="font-semibold">{b.name}</span>
                    <span className="ml-2 text-blue-200">{formatTime(b.start_time)}</span>
                  </span>
                  {r ? (
                    <span className={`${chipBase} ${statusChip[r.status]}`}>
                      {statusSymbol[r.status]} {statusLabel[r.status]}
                      {r.checked_in_at ? ` · ${formatClockIST(r.checked_in_at)}` : ""}
                    </span>
                  ) : (
                    <span className="text-blue-200">Not checked in</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {streak > 0 && (
        <section className="flex items-center gap-4 rounded-2xl bg-amber-50 p-4 shadow-[0_0_0_1px_rgb(250_141_3/0.25)] dark:bg-amber-950">
          <span className="font-display flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-amber-500 text-2xl font-extrabold text-blue-900 tabular-nums">
            {streak}
          </span>
          <span>
            <span className="block font-bold text-zinc-900 dark:text-zinc-100">
              {streak === 1 ? "class attended" : "classes in a row"}
            </span>
            <span className="block text-sm text-amber-800 dark:text-amber-200">
              {streak >= 10 ? "Brilliant. Keep it going!" : "Don't miss the next one to keep it going."}
            </span>
          </span>
        </section>
      )}

      <section className={ui.card}>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className={ui.h2}>{MONTHS[m - 1]} register</h2>
          {pct !== null && (
            <span className={`font-display text-xl font-extrabold ${pct < 75 ? "text-red-600" : "text-green-700 dark:text-green-400"}`}>{pct}%</span>
          )}
        </div>
        <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-zinc-500" aria-hidden="true">
          {["S", "M", "T", "W", "T", "F", "S"].map((w, i) => (
            <span key={i}>{w}</span>
          ))}
        </div>
        <ol className="mt-1.5 grid grid-cols-7 gap-1.5">
          {cells.map((c, i) =>
            c === null ? (
              <li key={i} aria-hidden="true" />
            ) : (
              <li
                key={i}
                title={`${c.day} ${MONTHS[m - 1]}: ${c.status ? statusLabel[c.status] : c.future ? "upcoming" : "no class"}`}
                className={`flex aspect-square items-center justify-center rounded-lg text-xs font-bold ${
                  c.status
                    ? statusChip[c.status]
                    : c.day === d
                      ? "border-[1.5px] border-dashed border-zinc-400 text-zinc-600 dark:text-zinc-300"
                      : "text-zinc-400 dark:text-zinc-600"
                }`}
              >
                <span className="sr-only">{c.status ? `${c.day}: ${statusLabel[c.status]}` : c.day}</span>
                <span aria-hidden="true">{c.status ? statusSymbol[c.status] : c.day}</span>
              </li>
            ),
          )}
        </ol>
        <p className={`${ui.muted} mt-3 flex flex-wrap gap-x-3 text-xs`}>
          <span>✓ present</span>
          <span>◷ late</span>
          <span>✕ absent</span>
          <span>number: no class</span>
        </p>
        {pct !== null && pct < 75 && (
          <p className={`${ui.error} mt-3`}>Below 75% this month. Try not to miss the next classes.</p>
        )}
      </section>

      {extras.length > 0 && (
        <section className={ui.card}>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className={ui.h2}>Extra classes</h2>
            <span className="font-display text-xl font-extrabold text-blue-600 dark:text-blue-300">{extraCount}</span>
          </div>
          <p className={`${ui.muted} mb-2 text-xs`}>Classes you attended in another batch this month. They don&apos;t change your %.</p>
          <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
            {extras.map((e, i) => (
              <li key={i} className="flex items-center justify-between gap-2 py-2.5">
                <span>
                  {e.batch_sessions.session_date.slice(8)}/{e.batch_sessions.session_date.slice(5, 7)} ·{" "}
                  {e.batch_sessions.batches.name}
                </span>
                <span
                  className={`${chipBase} ${
                    e.guest_status === "approved"
                      ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200"
                      : e.guest_status === "pending"
                        ? "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                        : "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
                  }`}
                >
                  {e.guest_status === "approved" ? "✓ Counted" : e.guest_status === "pending" ? "Waiting for approval" : "Not approved"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {recs.length > 0 && (
        <section className={ui.card}>
          <h2 className={`${ui.h2} mb-2`}>Recent classes</h2>
          <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
            {recs.slice(0, 10).map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-2 py-2.5">
                <span>
                  {r.batch_sessions.session_date.slice(8)}/{r.batch_sessions.session_date.slice(5, 7)} ·{" "}
                  {r.batch_sessions.batches.name}
                </span>
                <span className={`${chipBase} ${statusChip[r.status]}`}>
                  {statusSymbol[r.status]} {statusLabel[r.status]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

import Link from "next/link";
import { allowedBatchIds, isAdminRole, isTopRole, requireStaff } from "@/lib/auth";
import { formatClockIST, formatDate, formatTime } from "@/lib/time";
import { ui } from "@/components/ui";
import { DayTimeline } from "./day-timeline";
import { reviewGuest } from "./today/guest-actions";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingFaceRequestCount } from "@/lib/face-review";
import { loadDashboard } from "@/lib/dashboard";
import { AutoRefresh } from "./_dashboard/auto-refresh";
import { NowBanner } from "./_dashboard/now-banner";
import { Attention, type AttentionItem } from "./_dashboard/attention";
import { FollowUps } from "./_dashboard/follow-up";
import { AttendanceGrid } from "./_dashboard/attendance-grid";
import { CentreCompare } from "./_dashboard/centre-compare";
import { TeacherClasses } from "./_dashboard/teacher-classes";
import { EmptyDay } from "./_dashboard/empty-day";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string; centre?: string }> }) {
  const { error, centre: centreParam } = await searchParams;
  const { supabase, staff } = await requireStaff();
  const scope = await allowedBatchIds(); // null = admin; [] = teacher with no batches yet
  const isAdmin = isAdminRole(staff.role);
  const isTeacher = !!scope;
  const db = createAdminClient();

  const d = await loadDashboard(db, { scope, centre: centreParam ?? null, isAdmin });

  // Guest check-ins waiting for approval in batches this person can see (row-level security limits teachers).
  const [{ data: pendingRows }, faceReviews] = await Promise.all([
    supabase
      .from("attendance")
      .select("id, checked_in_at, students(name, roll_no), batch_sessions!inner(session_date, batch_id, batches(name))")
      .eq("guest_status", "pending")
      .in("batch_sessions.batch_id", d.viewIds.length ? d.viewIds : ["00000000-0000-0000-0000-000000000000"])
      .order("checked_in_at", { ascending: false })
      .limit(30),
    pendingFaceRequestCount(db),
  ]);
  const pending = (pendingRows ?? []) as unknown as {
    id: string;
    checked_in_at: string | null;
    students: { name: string; roll_no: string } | null;
    batch_sessions: { session_date: string; batch_id: string; batches: { name: string } };
  }[];

  const absentRun = d.followUps.filter((f) => f.absentRun >= 3).length;
  const low = d.followUps.length - absentRun;
  const attention: AttentionItem[] = [
    { key: "guests", count: pending.length, text: "guest check-ins waiting for approval", href: "#guests", action: "Review", tone: "amber" },
    { key: "absent", count: absentRun, text: "students absent 3 classes or more in a row", href: "#follow-up", action: "Call", tone: "red" },
    { key: "faces", count: faceReviews, text: "face registrations from students to review", href: "/admin/faces", action: "Review", tone: "amber" },
    ...(isAdmin
      ? [{ key: "wa", count: d.failedMessages, text: "WhatsApp messages failed in the last 7 days", href: "/admin/alerts", action: "See why", tone: "red" as const }]
      : []),
    ...(isAdmin
      ? [{ key: "teacher", count: d.noTeacher.length, text: `batches with no teacher (${d.noTeacher.slice(0, 3).map((b) => b.name).join(", ")}${d.noTeacher.length > 3 ? "…" : ""})`, href: "/admin/batches", action: "Assign", tone: "amber" as const }]
      : []),
    { key: "low", count: low, text: "students below 75% in the last 30 days", href: "#follow-up", action: "See", tone: "amber" },
    { key: "noface", count: d.withoutFace, text: "students without a registered face", href: "/admin/students", action: "Open", tone: "blue" },
  ];

  const todays = d.regularToday;
  const allOff = todays.length > 0 && todays.every((b) => b.state === "off");
  const empty = todays.length === 0 || allOff;
  const holidayNote = allOff ? (todays.find((b) => b.note)?.note ?? null) : null;
  const centreName = d.centres.find((c) => c.id === d.centre)?.name;

  return (
    <div className="space-y-6">
      <AutoRefresh seconds={30} />
      {error === "admin-only" && <p className={ui.error}>Only admins can do that.</p>}

      <div className="flex flex-wrap items-end gap-3">
        <div>
          <p className={ui.muted}>
            {new Date(`${d.today}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}
          </p>
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
            {greeting(d.nowMin)}, {staff.name.split(" ")[0]}
          </h1>
        </div>
        {d.centres.length > 1 && (
          <nav aria-label="Centre" className="ml-auto flex rounded-xl bg-white p-1 shadow-[0_0_0_1px_rgb(15_42_92/0.1)] dark:bg-zinc-900 dark:shadow-[0_0_0_1px_rgb(255_255_255/0.1)]">
            {[{ id: "", name: "All centres" }, ...d.centres].map((c) => {
              const on = (d.centre ?? "") === c.id;
              return (
                <Link
                  key={c.id || "all"}
                  href={c.id ? `/admin?centre=${c.id}` : "/admin"}
                  aria-current={on ? "page" : undefined}
                  className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition ${
                    on ? "bg-blue-900 text-white dark:bg-blue-600" : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  }`}
                >
                  {c.name}
                </Link>
              );
            })}
          </nav>
        )}
      </div>

      {scope && scope.length === 0 && (
        <p className="rounded-xl bg-amber-100 px-3.5 py-2.5 text-sm font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          No batches are assigned to you yet. Ask the admin to tick your name under Teachers on your batches.
        </p>
      )}

      {!empty && <NowBanner today={todays} dropIn={d.dropInToday} nowMin={d.nowMin} />}

      <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
        <Attention items={attention} />
        <div className="grid grid-cols-2 gap-4 self-start">
          <Stat label={centreName ? `Students · ${centreName}` : isTeacher ? "My students" : "Active students"} value={d.studentCount} href="/admin/students" />
          <Stat label={isTeacher ? "My batches" : "Active batches"} value={d.batchCount} href="/admin/batches" />
          <Stat label="Classes today" value={todays.filter((b) => b.state !== "off").length} />
          <Stat label="Checked in today" value={todays.reduce((n, b) => n + b.present + b.late, 0) + d.dropInToday.reduce((n, b) => n + b.present + b.late, 0)} />
        </div>
      </div>

      {pending.length > 0 && (
        <section id="guests" className={`${ui.card} scroll-mt-4 space-y-3 shadow-[0_0_0_1.5px_rgb(250_141_3/0.6)]`}>
          <div>
            <h2 className={ui.h2}>Guest check-ins waiting for approval ({pending.length})</h2>
            <p className={`${ui.muted} mt-1`}>
              Students who checked in to another batch&apos;s class without being added first. Approved visits count as
              additional classes; they never change any batch&apos;s attendance.
            </p>
          </div>
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {pending.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="min-w-48 flex-1 text-sm">
                  <span className="font-semibold">{g.students?.name ?? "Student"}</span>
                  <span className={`${ui.muted} ml-1.5`}>#{g.students?.roll_no}</span>
                  <span className="block text-zinc-600 dark:text-zinc-400">
                    {g.batch_sessions.batches.name} · {formatDate(g.batch_sessions.session_date)}
                    {g.checked_in_at ? ` · ${formatClockIST(g.checked_in_at)}` : ""} ·{" "}
                    <Link
                      className="underline"
                      href={`/admin/today?batch=${g.batch_sessions.batch_id}&date=${g.batch_sessions.session_date}`}
                    >
                      see selfie
                    </Link>
                  </span>
                </span>
                <form action={reviewGuest} className="flex gap-1.5">
                  <input type="hidden" name="attendance_id" value={g.id} />
                  <button name="decision" value="approve" className={`${ui.button} min-h-9 px-3 py-1.5`}>Approve</button>
                  <button name="decision" value="reject" className={ui.buttonDanger}>Reject</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}
      {isTopRole(staff.role) && d.centreSummaries.length > 1 && <CentreCompare centres={d.centreSummaries} />}

      {empty ? (
        <EmptyDay kind={allOff ? "holiday" : d.weekday === 0 ? "sunday" : "none"} note={holidayNote} />
      ) : isTeacher ? (
        <TeacherClasses batches={todays} />
      ) : (
        <section className={ui.card}>
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 className={ui.h2}>Today · {formatDate(d.today)}</h2>
            <Link href="/admin/reports" className="ml-auto text-sm underline">Reports →</Link>
          </div>
          <div className="space-y-5">
            <DayTimeline batches={todays} nowMinutes={d.nowMin} />
            <div className="overflow-x-auto">
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th className={ui.th}>Batch</th>
                    <th className={ui.th}>Time</th>
                    <th className={`${ui.th} text-right`}>Present</th>
                    <th className={`${ui.th} text-right`}>Late</th>
                    <th className={`${ui.th} text-right`}>Absent</th>
                    <th className={`${ui.th} text-right`}>Not yet</th>
                    <th className={ui.th}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {todays.map((b) => {
                    const notYet = Math.max(0, b.total - b.present - b.late - b.absent);
                    return (
                      <tr key={b.id}>
                        <td className={ui.td}>
                          <Link className="underline" href={`/admin/today?batch=${b.id}`}>{b.name}</Link>
                        </td>
                        <td className={ui.td}>
                          {formatTime(b.start_time)} – {formatTime(b.end_time)}
                          {b.changeLabel && <span className="block text-xs font-semibold text-amber-700 dark:text-amber-400">{b.changeLabel}</span>}
                        </td>
                        <td className={`${ui.td} text-right font-semibold tabular-nums text-green-700 dark:text-green-400`}>{b.present}</td>
                        <td className={`${ui.td} text-right font-semibold tabular-nums text-amber-600 dark:text-amber-400`}>{b.late}</td>
                        <td className={`${ui.td} text-right font-semibold tabular-nums text-red-600 dark:text-red-400`}>{b.absent}</td>
                        <td className={`${ui.td} text-right tabular-nums`}>{b.state === "off" ? "—" : notYet}</td>
                        <td className={ui.td}>
                          {b.state === "off" ? `${b.offLabel}${b.note ? ` – ${b.note}` : ""}` : "Scheduled"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      <FollowUps students={d.followUps} />
      <AttendanceGrid rows={d.grid} dates={d.dates} />
    </div>
  );
}

function greeting(min: number) {
  return min < 12 * 60 ? "Good morning" : min < 17 * 60 ? "Good afternoon" : "Good evening";
}

function Stat({ label, value, href, warn }: { label: string; value: number; href?: string; warn?: boolean }) {
  const body = (
    <div className={`${ui.card} h-full border-t-4 ${warn ? "border-amber-500" : "border-blue-600"} ${href ? "transition hover:-translate-y-0.5" : ""}`}>
      <p className="text-sm font-medium text-zinc-600 dark:text-zinc-400">{label}</p>
      <p className={`font-display mt-1 text-4xl font-extrabold tabular-nums ${warn ? "text-amber-600" : "text-zinc-900 dark:text-zinc-100"}`}>{value}</p>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

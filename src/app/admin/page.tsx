import { formatDate } from "@/lib/time";
import Link from "next/link";
import { allowedBatchIds, requireStaff } from "@/lib/auth";
import { formatClockIST, formatTime, nowIST, toMinutes, todayIST, weekdayOf } from "@/lib/time";
import { isOpenAt } from "@/lib/checkin";
import { batchesOnDay, type Schedule } from "@/lib/schedule";
import { ui } from "@/components/ui";
import { DayTimeline, type TimelineBatch } from "./day-timeline";
import { reviewGuest } from "./today/guest-actions";
import { createAdminClient } from "@/lib/supabase/admin";
import { pendingFaceRequestCount } from "@/lib/face-review";

type Batch = {
  id: string;
  name: string;
  schedule: Schedule;
  student_batches: { count: number }[];
};

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { supabase } = await requireStaff();
  const scope = await allowedBatchIds(); // null = admin; [] = teacher with no batches yet
  // Guest check-ins waiting for approval in batches this person can see (row-level security limits teachers).
  const { data: pendingRows } = await supabase
    .from("attendance")
    .select("id, checked_in_at, students(name, roll_no), batch_sessions!inner(session_date, batch_id, batches(name))")
    .eq("guest_status", "pending")
    .order("checked_in_at", { ascending: false })
    .limit(30);
  const faceReviews = await pendingFaceRequestCount(createAdminClient());
  const pending = (pendingRows ?? []) as unknown as {
    id: string;
    checked_in_at: string | null;
    students: { name: string; roll_no: string } | null;
    batch_sessions: { session_date: string; batch_id: string; batches: { name: string } };
  }[];
  const today = todayIST();
  const weekday = weekdayOf(today);

  const [students, batches, sessions, todayMarks, noFace] = await Promise.all([
    supabase.from("students").select("id", { count: "exact", head: true }).eq("active", true),
    supabase
      .from("batches")
      .select("id, name, schedule, student_batches(count)")
      .eq("active", true),
    supabase.from("batch_sessions").select("batch_id, status, note").eq("session_date", today),
    supabase
      .from("attendance")
      .select("status, batch_sessions!inner(batch_id, session_date)")
      .eq("batch_sessions.session_date", today)
      .is("guest_status", null), // guests are additional classes, not part of a batch's count
    supabase.from("students").select("id, face_embeddings(count)").eq("active", true),
  ]);

  const todays = batchesOnDay((batches.data ?? []) as Batch[], weekday);
  const statusByBatch = new Map((sessions.data ?? []).map((s) => [s.batch_id, s]));
  const counts = new Map<string, { present: number; late: number; absent: number }>();
  for (const m of (todayMarks.data ?? []) as unknown as { status: "present" | "late" | "absent"; batch_sessions: { batch_id: string } }[]) {
    const c = counts.get(m.batch_sessions.batch_id) ?? { present: 0, late: 0, absent: 0 };
    c[m.status]++;
    counts.set(m.batch_sessions.batch_id, c);
  }
  const withoutFace = ((noFace.data ?? []) as { face_embeddings: { count: number }[] }[]).filter(
    (s) => !s.face_embeddings[0]?.count,
  ).length;

  const nowMin = nowIST().minutes;
  const timeline: TimelineBatch[] = todays.map((b) => {
    const s = statusByBatch.get(b.id);
    const c = counts.get(b.id) ?? { present: 0, late: 0, absent: 0 };
    const off = s && s.status !== "scheduled";
    return {
      id: b.id,
      name: b.name,
      start_time: b.start_time,
      end_time: b.end_time,
      ...c,
      total: b.student_batches[0]?.count ?? 0,
      state: off ? "off" : isOpenAt(b, nowMin) ? "live" : nowMin > toMinutes(b.end_time) ? "done" : "upcoming",
      offLabel: off ? (s.status === "holiday" ? "Holiday" : "Cancelled") : undefined,
    };
  });

  return (
    <div className="space-y-6">
      {error === "admin-only" && <p className={ui.error}>Only admins can do that.</p>}
      {faceReviews > 0 && (
        <Link
          href="/admin/faces"
          className="flex items-center justify-between gap-3 rounded-2xl bg-blue-100 px-4 py-3 text-sm font-medium text-blue-900 dark:bg-blue-950 dark:text-blue-100"
        >
          <span>
            <b>{faceReviews}</b> face registration{faceReviews === 1 ? "" : "s"} from students waiting for your review
          </span>
          <span className="font-semibold underline">Review →</span>
        </Link>
      )}
      {pending.length > 0 && (
        <section className={`${ui.card} space-y-3 shadow-[0_0_0_1.5px_rgb(250_141_3/0.6)]`}>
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
      {scope && scope.length === 0 && (
        <p className="rounded-xl bg-amber-100 px-3.5 py-2.5 text-sm font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          No batches are assigned to you yet. Ask the admin to tick your name under Teachers on your batches.
        </p>
      )}
      <div>
        <p className={ui.muted}>
          {new Date(`${today}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}
        </p>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">Dashboard</h1>
      </div>
      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Active students" value={students.count ?? 0} />
        <Stat label="Active batches" value={batches.data?.length ?? 0} />
        <Stat label="Batches today" value={todays.length} />
        <Stat label="Students without a registered face" value={withoutFace} href="/admin/students" warn={withoutFace > 0} />
      </div>
      <section className={ui.card}>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className={ui.h2}>Today · {today}</h2>
          <Link href="/admin/reports" className="ml-auto text-sm underline">Reports →</Link>
        </div>
        {todays.length === 0 ? (
          <p className={ui.muted}>No batches scheduled today.</p>
        ) : (
          <div className="space-y-5">
          <DayTimeline batches={timeline} nowMinutes={nowMin} />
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
                  const s = statusByBatch.get(b.id);
                  const status = s?.status ?? "scheduled";
                  const c = counts.get(b.id) ?? { present: 0, late: 0, absent: 0 };
                  const total = b.student_batches[0]?.count ?? 0;
                  const notYet = Math.max(0, total - c.present - c.late - c.absent);
                  return (
                    <tr key={b.id}>
                      <td className={ui.td}>
                        <Link className="underline" href={`/admin/today?batch=${b.id}`}>{b.name}</Link>
                      </td>
                      <td className={ui.td}>{formatTime(b.start_time)} – {formatTime(b.end_time)}</td>
                      <td className={`${ui.td} text-right font-semibold tabular-nums text-green-700 dark:text-green-400`}>{c.present}</td>
                      <td className={`${ui.td} text-right font-semibold tabular-nums text-amber-600 dark:text-amber-400`}>{c.late}</td>
                      <td className={`${ui.td} text-right font-semibold tabular-nums text-red-600 dark:text-red-400`}>{c.absent}</td>
                      <td className={`${ui.td} text-right tabular-nums`}>{status === "scheduled" ? notYet : "—"}</td>
                      <td className={ui.td}>
                        {status === "scheduled" ? "Scheduled" : `${status === "holiday" ? "Holiday" : "Cancelled"}${s?.note ? ` – ${s.note}` : ""}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </div>
        )}
      </section>
    </div>
  );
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

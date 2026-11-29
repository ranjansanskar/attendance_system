import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { formatTime, todayIST, weekdayOf } from "@/lib/time";
import { ui } from "@/components/ui";

type Batch = {
  id: string;
  name: string;
  start_time: string;
  end_time: string;
  days: number[];
  student_batches: { count: number }[];
};

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const { supabase } = await requireStaff();
  const today = todayIST();
  const weekday = weekdayOf(today);

  const [students, batches, sessions, todayMarks, noFace] = await Promise.all([
    supabase.from("students").select("id", { count: "exact", head: true }).eq("active", true),
    supabase
      .from("batches")
      .select("id, name, start_time, end_time, days, student_batches(count)")
      .eq("active", true)
      .order("start_time"),
    supabase.from("batch_sessions").select("batch_id, status, note").eq("session_date", today),
    supabase.from("attendance").select("status, batch_sessions!inner(batch_id, session_date)").eq("batch_sessions.session_date", today),
    supabase.from("students").select("id, face_embeddings(count)").eq("active", true),
  ]);

  const todays = ((batches.data ?? []) as Batch[]).filter((b) => b.days.includes(weekday));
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

  return (
    <div className="space-y-6">
      {error === "admin-only" && <p className={ui.error}>Only admins can do that.</p>}
      <h1 className={ui.h1}>Dashboard</h1>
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
                      <td className={`${ui.td} text-right tabular-nums text-green-700`}>{c.present}</td>
                      <td className={`${ui.td} text-right tabular-nums text-amber-600`}>{c.late}</td>
                      <td className={`${ui.td} text-right tabular-nums text-red-600`}>{c.absent}</td>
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
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, href, warn }: { label: string; value: number; href?: string; warn?: boolean }) {
  const body = (
    <div className={ui.card}>
      <p className={ui.muted}>{label}</p>
      <p className={`mt-1 text-3xl font-semibold ${warn ? "text-amber-600" : "text-zinc-900 dark:text-zinc-100"}`}>{value}</p>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

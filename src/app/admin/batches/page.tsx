import { isAdminRole, requireStaff } from "@/lib/auth";
import { formatDate, todayIST } from "@/lib/time";
import { firstStart, formatSchedule, type Schedule } from "@/lib/schedule";
import { scheduleTokens } from "@/lib/search";
import { ui } from "@/components/ui";
import { BatchForm } from "./batch-form";
import { BatchTable, type BatchListRow } from "./batch-table";
import { listCentres } from "@/lib/centre";
import { SessionForm } from "./session-form";
import { createBatch, setSessionStatus } from "./actions";

type Row = {
  id: string;
  name: string;
  subject: string | null;
  schedule: Schedule;
  active: boolean;
  student_batches: { count: number }[];
  batch_teachers: { staff: { name: string } | null }[];
};

export default async function BatchesPage() {
  const { supabase, staff } = await requireStaff();
  const today = todayIST();
  const [{ data }, { data: upcoming }] = await Promise.all([
    supabase
      .from("batches")
      .select("id, name, subject, schedule, active, student_batches(count), batch_teachers(staff(name))")
      .order("name"),
    supabase
      .from("batch_sessions")
      .select("session_date, status, note, batches(name)")
      .neq("status", "scheduled")
      .gte("session_date", today)
      .order("session_date")
      .limit(30),
  ]);
  // Centre names (migration 0010); empty before centres are set up.
  const [centres, { data: centreRows, error: centreErr }] = await Promise.all([
    listCentres(supabase),
    supabase.from("batches").select("id, centres(name)"),
  ]);
  const centreOf = new Map(
    centreErr ? [] : ((centreRows ?? []) as unknown as { id: string; centres: { name: string } | null }[]).map((r) => [r.id, r.centres?.name ?? null]),
  );
  const showCentre = !!centres && centres.length > 1;
  const batches = ((data ?? []) as unknown as Row[]).sort(
    (a, b) => Number(b.active) - Number(a.active) || firstStart(a.schedule).localeCompare(firstStart(b.schedule)),
  );
  const isAdmin = isAdminRole(staff.role);
  const rows: BatchListRow[] = batches.map((b) => ({
    id: b.id,
    name: b.name,
    subject: b.subject,
    centre: centreOf.get(b.id) ?? null,
    timings: formatSchedule(b.schedule),
    timeTokens: scheduleTokens(b.schedule),
    teachers: b.batch_teachers.map((t) => t.staff?.name).filter((n): n is string => !!n),
    students: b.student_batches[0]?.count ?? 0,
    active: b.active,
  }));

  return (
    <div className="space-y-6">
      <h1 className={ui.h1}>Batches</h1>

      <section className={ui.card}>
        {batches.length === 0 ? (
          <p className={ui.muted}>No batches yet. Create the first one below.</p>
        ) : (
          <BatchTable rows={rows} showCentre={showCentre} isAdmin={isAdmin} />
        )}
      </section>

      {isAdmin && (
        <>
          <section className={ui.card}>
            <h2 className={`${ui.h2} mb-4`}>Holiday or cancellation for all batches</h2>
            <SessionForm action={setSessionStatus.bind(null, "all")} defaultDate={today} allBatches />
            {upcoming && upcoming.length > 0 && (
              <div className="mt-4">
                <p className={`${ui.label}`}>Upcoming holidays and cancellations</p>
                <ul className="space-y-1 text-sm text-zinc-700 dark:text-zinc-300">
                  {(upcoming as unknown as { session_date: string; status: string; note: string | null; batches: { name: string } }[]).map(
                    (s, i) => (
                      <li key={i}>
                        {formatDate(s.session_date)} · {s.batches.name} · {s.status}
                        {s.note ? ` – ${s.note}` : ""}
                      </li>
                    ),
                  )}
                </ul>
              </div>
            )}
          </section>

          <section className={ui.card}>
            <h2 className={`${ui.h2} mb-4`}>New batch</h2>
            <BatchForm action={createBatch} submitLabel="Create batch" centres={centres} />
          </section>
        </>
      )}
    </div>
  );
}

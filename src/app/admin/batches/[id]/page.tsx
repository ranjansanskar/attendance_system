import { formatDate } from "@/lib/time";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isAdminRole, isTopRole, type PanelRole, requireStaff, ROLE_LABEL } from "@/lib/auth";
import { formatClockIST, formatTime, todayIST, weekdayOf } from "@/lib/time";
import { ui } from "@/components/ui";
import { BatchForm, type BatchValues } from "../batch-form";
import { SessionForm } from "../session-form";
import { addExtraClass, mergeBatch, rescheduleClass, setBatchActive, setBatchTeachers, setSessionStatus, undoClassChange, updateBatch } from "../actions";
import { ClassChangeForm, UndoClassChange, type UpcomingClass } from "../class-change-form";
import { MergeForm } from "../merge-form";
import { DangerDelete } from "@/components/danger-delete";
import { deleteBatch } from "../../delete-actions";
import { formatSchedule, ruleFor, type Schedule } from "@/lib/schedule";
import { listCentres } from "@/lib/centre";
import { BatchMembers, type Candidate } from "./batch-members";

export default async function BatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, staff } = await requireStaff();
  const today = todayIST();

  const [
    { data: batch },
    { data: members },
    { data: sessions },
    { data: todayRows },
    { data: otherBatches },
    { data: teacherRows },
    { data: assignedRows },
  ] = await Promise.all([
    supabase.from("batches").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("student_batches")
      .select("students(id, roll_no, name, checkin_method, active)")
      .eq("batch_id", id),
    supabase
      .from("batch_sessions")
      .select("session_date, status, note")
      .eq("batch_id", id)
      .neq("status", "scheduled")
      .gte("session_date", today)
      .order("session_date"),
    supabase
      .from("attendance")
      .select("student_id, status, checked_in_at, method, batch_sessions!inner(batch_id, session_date)")
      .eq("batch_sessions.batch_id", id)
      .eq("batch_sessions.session_date", today)
      .is("guest_status", null),
    supabase.from("batches").select("id, name, schedule").neq("id", id).order("name"),
    supabase.from("staff").select("id, name, role").in("role", ["teacher", "admin", "director", "boss"]).order("name"),
    supabase.from("batch_teachers").select("staff_id, staff(name)").eq("batch_id", id),
  ]);
  if (!batch) notFound();

  // Next 8 weeks of classes, for rescheduling, and the rescheduled / extra classes among them.
  // select("*"): before migration 0019 there are no timing columns, and every class follows the timetable.
  const horizon = new Date(Date.parse(`${today}T12:00:00Z`) + 56 * 86_400_000).toISOString().slice(0, 10);
  const { data: upcomingRows } = await supabase
    .from("batch_sessions")
    .select("*")
    .eq("batch_id", id)
    .gte("session_date", today)
    .lte("session_date", horizon);
  type UpRow = { session_date: string; status: string; note: string | null; start_time?: string | null; end_time?: string | null; kind?: string; moved_from?: string | null };
  const upByDate = new Map(((upcomingRows ?? []) as UpRow[]).map((r) => [r.session_date, r]));
  const dayLabel = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const upcoming: UpcomingClass[] = [];
  for (let i = 0; i <= 56; i++) {
    const d = new Date(Date.parse(`${today}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
    const row = upByDate.get(d);
    const t = row?.start_time && row.end_time ? { start_time: row.start_time, end_time: row.end_time } : ruleFor(batch.schedule as Schedule, weekdayOf(d));
    if (!t || (row && row.status !== "scheduled")) continue;
    upcoming.push({
      date: d,
      label: `${dayLabel(d)} · ${formatTime(t.start_time)}${row?.kind === "extra" ? " (extra)" : row?.start_time ? " (moved)" : ""}`,
      start: t.start_time.slice(0, 5),
      end: t.end_time.slice(0, 5),
    });
  }
  const changed = ((upcomingRows ?? []) as UpRow[])
    .filter((r) => r.start_time && r.end_time)
    .sort((a, b) => a.session_date.localeCompare(b.session_date));
  const { data: sessionIds } = await supabase.from("batch_sessions").select("id").eq("batch_id", id);
  const heldCount = (sessionIds ?? []).length;
  const { count: batchAttendance } = heldCount
    ? await supabase.from("attendance").select("id", { count: "exact", head: true }).in("session_id", (sessionIds ?? []).map((x) => x.id))
    : { count: 0 };
  // Everyone who could be added (admins only): active students with their current batches, for the search box.
  const { data: candidateRows } = isAdminRole(staff.role)
    ? await supabase.from("students").select("id, name, roll_no, student_batches(batches(name))").eq("active", true).order("name")
    : { data: [] };
  const candidates: Candidate[] = ((candidateRows ?? []) as unknown as { id: string; name: string; roll_no: string; student_batches: { batches: { name: string } | null }[] }[]).map((c) => ({
    id: c.id,
    name: c.name,
    roll_no: c.roll_no,
    batches: c.student_batches.map((b) => b.batches?.name).filter(Boolean).join(", "),
  }));
  const todayByStudent = new Map(
    ((todayRows ?? []) as { student_id: string; status: string; checked_in_at: string | null; method: string }[]).map((r) => [
      r.student_id,
      r,
    ]),
  );

  const students = ((members ?? []) as unknown as { students: { id: string; roll_no: string; name: string; checkin_method: string; active: boolean } }[])
    .map((m) => m.students)
    .sort((a, b) => a.roll_no.localeCompare(b.roll_no, undefined, { numeric: true }));
  const isAdmin = isAdminRole(staff.role);
  const centres = await listCentres(supabase); // null before centres are set up (migration 0010)
  const centreName = centres?.find((c) => c.id === (batch as { centre_id?: string | null }).centre_id)?.name;
  const assigned = ((assignedRows ?? []) as unknown as { staff_id: string; staff: { name: string } | null }[]);
  const assignedIds = new Set(assigned.map((a) => a.staff_id));
  // Teachers first, then admins (who can also teach a batch).
  const teachers = ((teacherRows ?? []) as { id: string; name: string; role: PanelRole }[]).sort(
    (a, b) => Number(a.role !== "teacher") - Number(b.role !== "teacher") || a.name.localeCompare(b.name),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/batches" className={ui.muted}>← Batches</Link>
        <h1 className={ui.h1}>{batch.name}</h1>
        {!batch.active && <span className="rounded bg-zinc-200 px-2 py-0.5 text-xs dark:bg-zinc-800">Inactive</span>}
      </div>
      <p className={ui.muted}>
        {centreName && `${centreName} · `}
        {formatSchedule(batch.schedule as Schedule)}
        {assigned.length > 0 && ` · Teacher${assigned.length > 1 ? "s" : ""}: ${assigned.map((a) => a.staff?.name).filter(Boolean).join(", ")}`}
      </p>

      {isAdmin && (
        <section className={ui.card}>
          <h2 className={ui.h2}>Teachers</h2>
          <p className={`${ui.muted} mt-1 mb-4`}>
            Teachers see and mark attendance only for the batches they are ticked on. You can tick admins too, to show
            they teach this batch; admins still see every batch.
          </p>
          {teachers.length === 0 ? (
            <p className={ui.muted}>
              No staff accounts yet. Add them in <Link className="underline" href="/admin/settings">Settings</Link>.
            </p>
          ) : (
            <form action={setBatchTeachers.bind(null, id)} className="space-y-4">
              <fieldset>
                <legend className="sr-only">Teachers for {batch.name}</legend>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {teachers.map((t) => (
                    <label
                      key={t.id}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border-[1.5px] border-zinc-200 bg-white px-3.5 py-2 text-sm font-medium has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50 dark:border-zinc-700 dark:bg-zinc-900 dark:has-[:checked]:bg-blue-950"
                    >
                      <input type="checkbox" name="teacher_id" value={t.id} defaultChecked={assignedIds.has(t.id)} className="h-4 w-4 accent-blue-600" />
                      {t.name}
                      {t.role !== "teacher" && <span className="text-xs font-semibold text-zinc-500">({ROLE_LABEL[t.role].toLowerCase()})</span>}
                    </label>
                  ))}
                </div>
              </fieldset>
              <button className={ui.button}>Save teachers</button>
            </form>
          )}
        </section>
      )}

      {isAdmin && (
        <section className={ui.card}>
          <h2 className={`${ui.h2} mb-4`}>Details</h2>
          <BatchForm action={updateBatch.bind(null, id)} initial={batch as BatchValues} submitLabel="Save changes" centres={centres} />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <form action={setBatchActive.bind(null, id, !batch.active)}>
              <button className={batch.active ? ui.buttonDanger : ui.buttonSecondary}>
                {batch.active ? "Deactivate batch" : "Reactivate batch"}
              </button>
            </form>
            {isTopRole(staff.role) && (
            <DangerDelete
              label="Delete batch…"
              title={`Delete ${batch.name}?`}
              lose={[
                "The batch, its timings and teacher assignments",
                `${heldCount ?? 0} class${heldCount === 1 ? "" : "es"} and their ${batchAttendance ?? 0} attendance record${batchAttendance === 1 ? "" : "s"}, so past reports will no longer include them`,
                `Membership of its ${students.length} student${students.length === 1 ? "" : "s"}`,
              ]}
              keep={["The students themselves and their other batches", "Tip: “Deactivate batch” hides it but keeps its history in reports"]}
              confirmWord={batch.name}
              confirmHint="Batch name"
              action={deleteBatch.bind(null, id)}
              redirectTo="/admin/batches"
              buttonClassName="text-sm font-semibold text-red-600 underline underline-offset-2 hover:text-red-700 dark:text-red-400"
            />
            )}
          </div>
        </section>
      )}

      {isAdmin && (otherBatches ?? []).length > 0 && (
        <section className={ui.card}>
          <h2 className={`${ui.h2} mb-4`}>Merge another batch into this one</h2>
          <MergeForm
            action={mergeBatch.bind(null, id)}
            others={(otherBatches ?? []).map((b) => ({ id: b.id, name: b.name, timings: formatSchedule(b.schedule as Schedule) }))}
            suggestedName={batch.name.replace(/\s*\([^)]*\)\s*$/, "")}
          />
        </section>
      )}

      {isAdmin && batch.active && (
        <section className={ui.card}>
          <h2 className={`${ui.h2} mb-4`}>Reschedule or add a class</h2>
          <ClassChangeForm
            reschedule={rescheduleClass.bind(null, id)}
            addExtra={addExtraClass.bind(null, id)}
            upcoming={upcoming}
            defaultDate={today}
          />
          {changed.length > 0 && (
            <div className="mt-5">
              <h3 className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">Upcoming changes</h3>
              <ul className="mt-2 divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
                {changed.map((r) => {
                  const extra = r.kind === "extra";
                  const movedDay = r.moved_from && r.moved_from !== r.session_date;
                  return (
                    <li key={r.session_date} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        {dayLabel(r.session_date)} · {formatTime(r.start_time!)}–{formatTime(r.end_time!)}
                      </span>
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                        {extra ? "Extra class" : movedDay ? `Moved from ${dayLabel(r.moved_from!)}` : "Time changed"}
                      </span>
                      {r.status !== "scheduled" && <span className="text-xs font-semibold text-red-700 dark:text-red-400">{r.status}</span>}
                      {r.note && !r.note.startsWith("Moved to") && <span className={ui.muted}>{r.note}</span>}
                      <span className="ml-auto">
                        <UndoClassChange
                          action={undoClassChange.bind(null, id, r.session_date)}
                          label={extra ? "Remove extra class" : movedDay ? `Move back to ${dayLabel(r.moved_from!)}` : "Back to usual time"}
                        />
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}

      {isAdmin && (
        <section className={ui.card}>
          <h2 className={`${ui.h2} mb-4`}>Cancel a class or mark a holiday</h2>
          <SessionForm action={setSessionStatus.bind(null, id)} defaultDate={today} />
          {sessions && sessions.length > 0 && (
            <ul className="mt-4 space-y-1 text-sm text-zinc-700 dark:text-zinc-300">
              {sessions.map((s) => (
                <li key={s.session_date}>
                  {formatDate(s.session_date)} · {s.status}
                  {s.note ? ` – ${s.note}` : ""}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <BatchMembers
        batchId={id}
        canEdit={isAdminRole(staff.role)}
        members={students.map((s) => {
          const r = todayByStudent.get(s.id);
          return { ...s, today: r ? { status: r.status, time: r.checked_in_at ? formatClockIST(r.checked_in_at) : null } : null };
        })}
        candidates={candidates}
        otherBatches={(otherBatches ?? []).map((b) => ({ id: b.id, name: b.name }))}
      />
    </div>
  );
}

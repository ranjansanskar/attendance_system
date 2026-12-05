import { formatDate } from "@/lib/time";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isAdminRole, type PanelRole, requireStaff, ROLE_LABEL } from "@/lib/auth";
import { formatClockIST, todayIST } from "@/lib/time";
import { ui } from "@/components/ui";
import { BatchForm, type BatchValues } from "../batch-form";
import { SessionForm } from "../session-form";
import { mergeBatch, setBatchActive, setBatchTeachers, setSessionStatus, updateBatch } from "../actions";
import { MergeForm } from "../merge-form";
import { formatSchedule, type Schedule } from "@/lib/schedule";
import { listCentres } from "@/lib/centre";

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
          <form action={setBatchActive.bind(null, id, !batch.active)} className="mt-4">
            <button className={batch.active ? ui.buttonDanger : ui.buttonSecondary}>
              {batch.active ? "Deactivate batch" : "Reactivate batch"}
            </button>
          </form>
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

      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-3`}>Students ({students.length})</h2>
        {students.length === 0 ? (
          <p className={ui.muted}>No students in this batch. Assign batches from a student&apos;s page or the CSV import.</p>
        ) : (
          <table className={ui.table}>
            <thead>
              <tr>
                <th className={ui.th}>Roll no</th>
                <th className={ui.th}>Name</th>
                <th className={ui.th}>Check-in</th>
                <th className={ui.th}>Today</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s) => (
                <tr key={s.id} className={s.active ? "" : "opacity-50"}>
                  <td className={ui.td}>{s.roll_no}</td>
                  <td className={ui.td}>
                    <Link className="underline" href={`/admin/students/${s.id}`}>{s.name}</Link>
                  </td>
                  <td className={ui.td}>{s.checkin_method === "kiosk" ? "Kiosk" : "Phone"}</td>
                  <td className={ui.td}>
                    {(() => {
                      const r = todayByStudent.get(s.id);
                      if (!r) return <span className="text-zinc-400">—</span>;
                      const color = r.status === "absent" ? "text-red-600" : r.status === "late" ? "text-amber-600" : "text-green-700";
                      return (
                        <span className={color}>
                          {r.status}
                          {r.checked_in_at ? ` · ${formatClockIST(r.checked_in_at)}` : ""}
                        </span>
                      );
                    })()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

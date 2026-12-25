import { DateInput } from "@/components/date-input";
import Link from "next/link";
import { allowedBatchIds, isAdminRole, requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatClockIST, formatDate, formatTime, nowIST, toMinutes, weekdayOf } from "@/lib/time";
import { batchesOnDay, firstStart, formatSchedule, overrideLabel, timingFor, type Schedule } from "@/lib/schedule";
import { loadOverrides } from "@/lib/class-overrides";
import { getFaceSettings } from "@/lib/face";
import { alertChip, alertLabel, ui, type AlertStatus } from "@/components/ui";
import { markAttendance } from "./actions";
import { addGuest, markGuestPresent, removeGuest, reviewGuest } from "./guest-actions";
import { StudentSearch } from "./student-search";
import { SearchSelect } from "@/components/search-select";
import { AutoSubmitForm } from "@/components/auto-submit-form";
import { scheduleTokens } from "@/lib/search";

export const metadata = { title: "Attendance" };
export const dynamic = "force-dynamic";

type Batch = { id: string; name: string; schedule: Schedule };
type Rec = {
  student_id: string;
  status: "present" | "late" | "absent";
  method: "phone" | "kiosk" | "teacher" | "system";
  checked_in_at: string | null;
  face_score: number | null;
  face_meta: { real?: number | null; live?: number | null } | null;
  gps_distance_m: number | null;
  selfie_path: string | null;
  note: string | null;
  staff: { name: string } | null;
  id: string;
  /** Set when this student is a guest (additional class) here; null for the batch's own students. */
  guest_status: "approved" | "pending" | "rejected" | null;
  students: { name: string; roll_no: string } | null;
  // One alert per attendance row (alerts.attendance_id is unique), so PostgREST may return an object or a list.
  alerts: AlertRow | AlertRow[] | null;
};
type AlertRow = { status: AlertStatus; error: string | null };
const alertOf = (r?: Rec) => (r ? (Array.isArray(r.alerts) ? r.alerts[0] : r.alerts) ?? null : null);

const STATUS_STYLE = {
  present: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300",
  late: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  absent: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
} as const;
const METHOD_LABEL = { phone: "Phone", kiosk: "Kiosk", teacher: "Teacher", system: "Auto" } as const;

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ batch?: string; date?: string }> }) {
  const sp = await searchParams;
  const { staff } = await requireStaff();
  const db = createAdminClient();
  const now = nowIST();
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) && sp.date <= now.date ? sp.date : now.date;

  // Teachers see only their assigned batches (this page reads with the server key, so filter here).
  const scope = await allowedBatchIds();
  let batchQuery = db.from("batches").select("id, name, schedule").eq("active", true);
  if (scope) batchQuery = batchQuery.in("id", scope);
  const { data: batchRows } = await batchQuery;
  const batches = ((batchRows ?? []) as Batch[]).sort((a, b) => firstStart(a.schedule).localeCompare(firstStart(b.schedule)));
  const weekday = weekdayOf(date);
  // Rescheduled / extra classes on this date use their own timing.
  const overrides = await loadOverrides(db, date, batches.map((b) => b.id));
  const onDay = batchesOnDay(batches, weekday, overrides);

  // Default: the batch running now, else the next one today, else the first of the day.
  const pickDefault = () => {
    if (date !== now.date) return onDay[0];
    return (
      onDay.find((b) => now.minutes >= toMinutes(b.start_time) - 15 && now.minutes <= toMinutes(b.end_time)) ??
      onDay.find((b) => toMinutes(b.start_time) > now.minutes) ??
      onDay.at(-1)
    );
  };
  const batch = batches.find((b) => b.id === sp.batch) ?? pickDefault();
  const rule = batch ? timingFor(batch, weekday, overrides) : null;

  const daysBack = (Date.parse(now.date) - Date.parse(date)) / 86_400_000;
  const canEdit = isAdminRole(staff.role) || daysBack <= 7;

  let content: React.ReactNode =
    scope && scope.length === 0 ? (
      <p className={ui.muted}>No batches are assigned to you yet. Ask the admin to add you as a teacher on your batches.</p>
    ) : (
      <p className={ui.muted}>No batch on this day.</p>
    );

  if (batch) {
    const [{ data: members }, { data: session }, { threshold }] = await Promise.all([
      db
        .from("student_batches")
        .select("students!inner(id, name, roll_no, active, checkin_method)")
        .eq("batch_id", batch.id)
        .eq("students.active", true),
      db.from("batch_sessions").select("id, status, note").eq("batch_id", batch.id).eq("session_date", date).maybeSingle(),
      getFaceSettings(db),
    ]);
    const students = ((members ?? []) as unknown as { students: { id: string; name: string; roll_no: string; checkin_method: string } }[])
      .map((m) => m.students)
      .sort((a, b) => a.name.localeCompare(b.name));

    const { data: recs } = session
      ? await db
          .from("attendance")
          .select(
            "id, student_id, status, method, checked_in_at, face_score, face_meta, gps_distance_m, selfie_path, note, guest_status, staff:marked_by(name), alerts(status, error), students(name, roll_no)",
          )
          .eq("session_id", session.id)
      : { data: [] };
    const byStudent = new Map(((recs ?? []) as unknown as Rec[]).map((r) => [r.student_id, r]));

    // Guests (additional class): added by a teacher in advance, and/or checked in to this class.
    const memberIds = new Set(students.map((s) => s.id));
    const [{ data: invitedRows }, { data: allStudents }] = await Promise.all([
      db.from("batch_guests").select("id, student_id, students(name, roll_no)").eq("batch_id", batch.id).eq("session_date", date),
      db.from("students").select("id, name, roll_no, student_batches(batches(name))").eq("active", true).order("name"),
    ]);
    const invited = (invitedRows ?? []) as unknown as { id: string; student_id: string; students: { name: string; roll_no: string } }[];
    const guestRecs = ((recs ?? []) as unknown as Rec[]).filter((r) => r.guest_status);
    const guests = [
      ...new Map(
        [
          ...invited.map((g) => [g.student_id, { studentId: g.student_id, name: g.students.name, roll: g.students.roll_no }] as const),
          ...guestRecs.map((r) => [r.student_id, { studentId: r.student_id, name: r.students?.name ?? "Student", roll: r.students?.roll_no ?? "" }] as const),
        ],
      ).values(),
    ].sort((a, b) => a.name.localeCompare(b.name));
    const inviteOf = new Map(invited.map((g) => [g.student_id, g.id]));
    const pickable = (
      (allStudents ?? []) as unknown as { id: string; name: string; roll_no: string; student_batches: { batches: { name: string } | null }[] }[]
    )
      .filter((s) => !memberIds.has(s.id) && !inviteOf.has(s.id))
      .map((s) => ({
        id: s.id,
        name: s.name,
        roll_no: s.roll_no,
        batches: s.student_batches.map((b) => b.batches?.name).filter(Boolean).join(", "),
      }));

    // Photos for review: today's selfie next to the student's first registered photo.
    const { data: refPhotos } = await db
      .from("face_embeddings")
      .select("student_id, photo_path, created_at")
      .in("student_id", [...students.map((s) => s.id), ...guests.map((g) => g.studentId)])
      .eq("source", "enrollment")
      .order("created_at");
    const refPath = new Map<string, string>();
    for (const p of refPhotos ?? []) if (p.photo_path && !refPath.has(p.student_id)) refPath.set(p.student_id, p.photo_path);
    const selfiePaths = [...byStudent.values()].map((r) => r.selfie_path).filter((p): p is string => !!p);
    const [selfieSigned, refSigned] = await Promise.all([
      selfiePaths.length ? db.storage.from("selfies").createSignedUrls(selfiePaths, 3600) : { data: [] },
      refPath.size ? db.storage.from("faces").createSignedUrls([...refPath.values()], 3600) : { data: [] },
    ]);
    const urls = new Map<string, string>();
    for (const s of [...(selfieSigned.data ?? []), ...(refSigned.data ?? [])]) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);

    const counts = { present: 0, late: 0, absent: 0, none: 0 };
    const alertCounts = new Map<AlertStatus, number>();
    for (const s of students) {
      const r = byStudent.get(s.id);
      counts[r ? r.status : "none"]++;
      const a = r?.status === "absent" ? alertOf(r) : null;
      if (a) alertCounts.set(a.status, (alertCounts.get(a.status) ?? 0) + 1);
    }
    const ALERT_ORDER: AlertStatus[] = ["read", "delivered", "sent", "sending", "queued", "failed", "skipped"];
    const alertSummary = ALERT_ORDER.filter((k) => alertCounts.has(k)).map((k) => `${alertCounts.get(k)} ${alertLabel[k].replace(/ ✓+$/, "").toLowerCase()}`);

    /** Worth a second look: low face match, or the anti-spoof / liveness models doubted it. */
    const suspicious = (r: Rec) =>
      (r.face_score != null && r.face_score < threshold + 0.1) ||
      (r.face_meta?.real != null && r.face_meta.real < 0.5) ||
      (r.face_meta?.live != null && r.face_meta.live < 0.5);

    const cancelled = session && session.status !== "scheduled";

    content = (
      <>
        <div className="flex flex-wrap gap-2 text-sm">
          <span className={`rounded-full px-3 py-1 ${STATUS_STYLE.present}`}>Present {counts.present}</span>
          <span className={`rounded-full px-3 py-1 ${STATUS_STYLE.late}`}>Late {counts.late}</span>
          <span className={`rounded-full px-3 py-1 ${STATUS_STYLE.absent}`}>Absent {counts.absent}</span>
          <span className="rounded-full bg-zinc-100 px-3 py-1 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            Not marked {counts.none}
          </span>
        </div>
        {alertSummary.length > 0 && (
          <p className={ui.muted}>
            Parent WhatsApp: {alertSummary.join(" · ")}.{" "}
            <Link href="/admin/alerts" className="font-semibold text-blue-600 underline dark:text-blue-300">Alert log</Link>
          </p>
        )}
        {cancelled && (
          <p className={ui.error}>
            This class is marked as {session.status} on {formatDate(date)}
            {session.note ? ` (${session.note})` : ""}. Restore it on the batch page to take attendance.
          </p>
        )}
        <div className="space-y-2">
          {students.map((s) => {
            const r = byStudent.get(s.id);
            const selfie = r?.selfie_path ? urls.get(r.selfie_path) : undefined;
            const ref = refPath.get(s.id) ? urls.get(refPath.get(s.id)!) : undefined;
            const flag = r && suspicious(r);
            return (
              <div key={s.id} className={`${ui.card} flex flex-wrap items-center gap-4 p-3 ${flag ? "ring-2 ring-amber-400" : ""}`}>
                <div className="flex gap-1">
                  <Thumb url={ref} label="Registered" />
                  <Thumb url={selfie} label="Today" />
                </div>
                <div className="min-w-40 flex-1">
                  <Link href={`/admin/students/${s.id}`} className="font-medium underline">{s.name}</Link>
                  <span className={`${ui.muted} ml-2`}>#{s.roll_no}</span>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                    {r ? (
                      <>
                        <span className={`rounded-full px-2 py-0.5 ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                        <span className={ui.muted}>
                          {METHOD_LABEL[r.method]}
                          {r.checked_in_at ? ` · ${formatClockIST(r.checked_in_at)}` : ""}
                          {r.face_score != null ? ` · face ${Math.round(r.face_score * 100)}%` : ""}
                          {r.gps_distance_m != null ? ` · ${Math.round(r.gps_distance_m)} m` : ""}
                          {r.method === "teacher" && r.staff ? ` · by ${r.staff.name}` : ""}
                          {r.note ? ` · “${r.note}”` : ""}
                        </span>
                        {flag && <span className="rounded bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Check photo</span>}
                        {(() => {
                          const a = r.status === "absent" ? alertOf(r) : null;
                          if (!a) return null;
                          return (
                            <span
                              title={a.error ?? undefined}
                              className={`rounded-full px-2 py-0.5 text-xs font-semibold ${alertChip[a.status]}`}
                            >
                              WhatsApp: {alertLabel[a.status]}
                              {a.error && (a.status === "failed" || a.status === "skipped") ? ` (${a.error})` : ""}
                            </span>
                          );
                        })()}
                      </>
                    ) : (
                      <span className={ui.muted}>Not marked</span>
                    )}
                  </p>
                </div>
                {canEdit && !cancelled && (
                  <form action={markAttendance} className="flex flex-wrap items-center gap-1.5">
                    <input type="hidden" name="batch_id" value={batch.id} />
                    <input type="hidden" name="date" value={date} />
                    <input type="hidden" name="student_id" value={s.id} />
                    <input
                      name="note"
                      placeholder="Reason (optional)"
                      defaultValue={r?.note ?? ""}
                      aria-label={`Reason for ${s.name}`}
                      className={`${ui.input} w-40 py-1.5`}
                    />
                    {/* First submit button = what Enter in the reason box triggers: save the reason, keep the status. */}
                    <button
                      name="status"
                      value={r?.status ?? ""}
                      disabled={!r}
                      title={r ? "Save the reason (or press Enter)" : "Mark Present, Late or Absent first"}
                      className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      Enter to save
                    </button>
                    <MarkButton status="present" current={r?.status} />
                    <MarkButton status="late" current={r?.status} />
                    <MarkButton status="absent" current={r?.status} />
                    {r && (
                      <button name="status" value="clear" className="px-2 text-sm text-zinc-500 underline">
                        Clear
                      </button>
                    )}
                  </form>
                )}
              </div>
            );
          })}
          {students.length === 0 && <p className={ui.muted}>No students in this batch.</p>}
        </div>

        <section className={`${ui.card} space-y-4`}>
          <div>
            <h2 className={ui.h2}>Guests · additional class</h2>
            <p className={`${ui.muted} mt-1`}>
              Students from other batches attending this class. Guests you add are counted when they check in; anyone
              else who checks in here waits for your approval. Guest visits never change any batch&apos;s attendance
              and don&apos;t excuse a student from their own class.
            </p>
          </div>

          {guests.length > 0 && (
            <ul className="space-y-2">
              {guests.map((g) => {
                const r = byStudent.get(g.studentId);
                const inviteId = inviteOf.get(g.studentId);
                const selfie = r?.selfie_path ? urls.get(r.selfie_path) : undefined;
                const ref = refPath.get(g.studentId) ? urls.get(refPath.get(g.studentId)!) : undefined;
                const state = !r ? "expected" : (r.guest_status ?? "approved");
                return (
                  <li
                    key={g.studentId}
                    className={`flex flex-wrap items-center gap-4 rounded-2xl border-[1.5px] p-3 ${
                      state === "pending" ? "border-amber-400 bg-amber-50 dark:bg-amber-950" : "border-zinc-200 dark:border-zinc-800"
                    }`}
                  >
                    <div className="flex gap-1">
                      <Thumb url={ref} label="Registered" />
                      <Thumb url={selfie} label="Today" />
                    </div>
                    <div className="min-w-40 flex-1">
                      <Link href={`/admin/students/${g.studentId}`} className="font-medium underline">{g.name}</Link>
                      {g.roll && <span className={`${ui.muted} ml-2`}>#{g.roll}</span>}
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                        <span
                          className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                            state === "approved"
                              ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200"
                              : state === "pending"
                                ? "bg-amber-200 text-amber-900 dark:bg-amber-900 dark:text-amber-100"
                                : state === "rejected"
                                  ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                                  : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                          }`}
                        >
                          {state === "approved"
                            ? `✓ Guest · ${r?.status === "late" ? "late" : "present"}`
                            : state === "pending"
                              ? "Waiting for your approval"
                              : state === "rejected"
                                ? "Not approved"
                                : "Added · not checked in yet"}
                        </span>
                        {r && (
                          <span className={ui.muted}>
                            {METHOD_LABEL[r.method]}
                            {r.checked_in_at ? ` · ${formatClockIST(r.checked_in_at)}` : ""}
                            {r.face_score != null ? ` · face ${Math.round(r.face_score * 100)}%` : ""}
                          </span>
                        )}
                        {!inviteId && r && <span className={ui.muted}>· not added in advance</span>}
                      </p>
                    </div>
                    {canEdit && (
                      <div className="flex flex-wrap gap-1.5">
                        {r && state !== "approved" && (
                          <form action={reviewGuest}>
                            <input type="hidden" name="attendance_id" value={r.id} />
                            <button name="decision" value="approve" className={`${ui.button} min-h-9 px-3 py-1.5`}>Approve</button>
                          </form>
                        )}
                        {r && state !== "rejected" && (
                          <form action={reviewGuest}>
                            <input type="hidden" name="attendance_id" value={r.id} />
                            <button name="decision" value="reject" className={ui.buttonDanger}>Reject</button>
                          </form>
                        )}
                        {!r && !cancelled && date <= now.date && (
                          <form action={markGuestPresent}>
                            <input type="hidden" name="batch_id" value={batch.id} />
                            <input type="hidden" name="date" value={date} />
                            <input type="hidden" name="student_id" value={g.studentId} />
                            <button className={`${ui.buttonSecondary} min-h-9 px-3 py-1.5`}>Mark present</button>
                          </form>
                        )}
                        {!r && inviteId && (
                          <form action={removeGuest}>
                            <input type="hidden" name="guest_id" value={inviteId} />
                            <button className={ui.buttonDanger}>Remove</button>
                          </form>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {canEdit && (
            <form action={addGuest} className="flex flex-wrap items-end gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <input type="hidden" name="batch_id" value={batch.id} />
              <div className="min-w-64 flex-1">
                <StudentSearch students={pickable} name="student_id" label="Add a guest (search a student from another batch)" />
              </div>
              <div>
                <label className={ui.label} htmlFor="guest_date">For class on</label>
                <DateInput id="guest_date" name="date" defaultValue={date} min={date < now.date ? date : now.date} />
              </div>
              <button className={ui.button}>Add guest</button>
            </form>
          )}
        </section>
      </>
    );
  }

  return (
    <div className="space-y-5">
      <h1 className={ui.h1}>Attendance</h1>
      <AutoSubmitForm className="flex flex-wrap items-end gap-3">
        <div>
          <label className={ui.label}>Date</label>
          <DateInput name="date" defaultValue={date} max={now.date} />
        </div>
        <div>
          <label className={ui.label}>Batch</label>
          <SearchSelect
            name="batch"
            defaultValue={batch?.id ?? ""}
            submitOnChange
            placeholder="Batch name or time (e.g. 4pm)"
            options={batches.map((b) => {
              const r = timingFor(b, weekday, overrides);
              const hint = r ? `${formatTime(r.start_time)}${r.override ? ` · ${overrideLabel(r.override, date)}` : ""}` : "not on this day";
              return { value: b.id, label: b.name, hint, tokens: scheduleTokens(b.schedule) };
            })}
          />
        </div>
        <Link href="/admin/today" className="pb-2 text-sm underline">Now</Link>
      </AutoSubmitForm>
      {!canEdit && <p className={ui.muted}>Teachers can change attendance for the last 7 days only.</p>}
      {batch && (
        <p className={ui.muted}>
          {batch.name} ·{" "}
          {rule ? `${formatTime(rule.start_time)}–${formatTime(rule.end_time)}` : `no class on this weekday (${formatSchedule(batch.schedule)})`}
          {rule?.override ? ` (${overrideLabel(rule.override, date)})` : ""}{" "}
          · {formatDate(date)}. Highlighted rows are worth a look: compare the two photos.
        </p>
      )}
      {content}
    </div>
  );
}

function Thumb({ url, label }: { url?: string; label: string }) {
  return url ? (
    <a href={url} target="_blank" rel="noreferrer" title={label}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={label} className="h-14 w-14 rounded-lg object-cover" />
    </a>
  ) : (
    <div title={label} className="flex h-14 w-14 items-center justify-center rounded-lg bg-zinc-100 text-[10px] text-zinc-400 dark:bg-zinc-800">
      {label === "Today" ? "no selfie" : "no photo"}
    </div>
  );
}

function MarkButton({ status, current }: { status: "present" | "late" | "absent"; current?: string }) {
  const active = current === status;
  const label = { present: "Present", late: "Late", absent: "Absent" }[status];
  return (
    <button
      name="status"
      value={status}
      className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
        active ? `${STATUS_STYLE[status]} border-transparent` : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
      }`}
    >
      {label}
    </button>
  );
}

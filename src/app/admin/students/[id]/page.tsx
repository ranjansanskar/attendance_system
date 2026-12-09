import { formatDate } from "@/lib/time";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isAdminRole, isTopRole, requireStaff } from "@/lib/auth";
import { formatClockIST } from "@/lib/time";
import { ui } from "@/components/ui";
import { StudentForm, type StudentValues } from "../student-form";
import { DangerDelete } from "@/components/danger-delete";
import { deleteStudent } from "../../delete-actions";
import { removeStudentDevice, resetStudentPhone, setStudentActive, updateStudent } from "../actions";
import { PinPanel, SendLoginPanel } from "../pin-panels";
import { createAdminClient } from "@/lib/supabase/admin";

type Rec = {
  id: string;
  status: "present" | "late" | "absent";
  method: string;
  checked_in_at: string | null;
  gps_distance_m: number | null;
  face_score: number | null;
  selfie_path: string | null;
  /** Reason a teacher recorded when marking (any status). */
  note: string | null;
  staff: { name: string } | null;
  /** Set for a guest visit to another batch (additional class); null for the student's own batches. */
  guest_status: "approved" | "pending" | "rejected" | null;
  batch_sessions: { session_date: string; batches: { name: string } };
};

export default async function StudentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, staff } = await requireStaff();

  const { count: attendanceCount } = await supabase.from("attendance").select("id", { count: "exact", head: true }).eq("student_id", id);
  const [{ data: student }, { data: batches }, { data: devices }, { data: records }, { count: faceCount }] = await Promise.all([
    supabase
      .from("students")
      .select(
        "id, roll_no, name, parent_name, parent_phone, student_phone, checkin_method, active, pin_set_at, pin_locked_until, login_sent_at, student_batches(batch_id)",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase.from("batches").select("id, name, active").order("name"),
    supabase
      .from("devices")
      .select("id, name, registered_at")
      .eq("student_id", id)
      .eq("kind", "student")
      .is("revoked_at", null)
      .order("registered_at"),
    supabase
      .from("attendance")
      .select(
        "id, status, method, checked_in_at, gps_distance_m, face_score, selfie_path, note, guest_status, staff:marked_by(name), batch_sessions(session_date, batches(name))",
      )
      .eq("student_id", id)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("face_embeddings")
      .select("id", { count: "exact", head: true })
      .eq("student_id", id)
      .eq("source", "enrollment"),
  ]);
  if (!student) notFound();
  const { data: faceRequest } = await createAdminClient()
    .from("face_requests")
    .select("status")
    .eq("student_id", id)
    .eq("status", "pending")
    .maybeSingle();

  // Short-lived links to check-in selfies (private bucket).
  const selfiePaths = ((records ?? []) as { selfie_path: string | null }[])
    .map((r) => r.selfie_path)
    .filter((p): p is string => !!p);
  const selfieUrls = new Map<string, string>();
  if (selfiePaths.length) {
    const { data: signed } = await createAdminClient().storage.from("selfies").createSignedUrls(selfiePaths, 3600);
    (signed ?? []).forEach((s) => s.path && s.signedUrl && selfieUrls.set(s.path, s.signedUrl));
  }

  const batchIds: string[] = student.student_batches.map((sb: { batch_id: string }) => sb.batch_id);
  const initial: StudentValues = { ...student, batch_ids: batchIds };
  // Show active batches plus any inactive ones the student is still in.
  const batchOptions = (batches ?? []).filter((b) => b.active || batchIds.includes(b.id));
  const isAdmin = isAdminRole(staff.role);
  const locked = student.pin_locked_until && new Date(student.pin_locked_until) > new Date();
  const recs = (records ?? []) as unknown as Rec[];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/students" className={ui.muted}>← Students</Link>
        <h1 className={ui.h1}>
          {student.name} <span className={ui.muted}>#{student.roll_no}</span>
        </h1>
        {!student.active && <span className="rounded bg-zinc-200 px-2 py-0.5 text-xs dark:bg-zinc-800">Inactive</span>}
        {isAdmin && (
          <Link href={`/admin/fees/students/${id}`} className={`${ui.buttonSecondary} ml-auto`}>
            Fees
          </Link>
        )}
      </div>

      {isAdmin ? (
        <section className={ui.card}>
          <StudentForm action={updateStudent.bind(null, id)} batches={batchOptions} initial={initial} submitLabel="Save changes" />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <form action={setStudentActive.bind(null, id, !student.active)}>
              <button className={student.active ? ui.buttonDanger : ui.buttonSecondary}>
                {student.active ? "Mark as left (deactivate)" : "Reactivate student"}
              </button>
            </form>
            {isTopRole(staff.role) && (
            <DangerDelete
              label="Delete student…"
              title={`Delete ${student.name}?`}
              lose={[
                "The student and their login (PIN and phones)",
                `${attendanceCount ?? 0} attendance record${attendanceCount === 1 ? "" : "s"}, so past reports will no longer include them`,
                `Membership of ${student.student_batches.length} batch${student.student_batches.length === 1 ? "" : "es"}`,
                "Face photos, check-in selfies, alerts and WhatsApp history",
              ]}
              keep={["Batches and other students", "Tip: “Mark as left” hides a student but keeps their history in reports"]}
              confirmWord={student.roll_no}
              confirmHint="Roll number"
              action={deleteStudent.bind(null, id)}
              redirectTo="/admin/students"
              buttonClassName="text-sm font-semibold text-red-600 underline underline-offset-2 hover:text-red-700 dark:text-red-400"
            />
            )}
          </div>
        </section>
      ) : (
        <section className={`${ui.card} space-y-1 text-sm`}>
          <p>Parent WhatsApp: {student.parent_phone}</p>
          <p>Check-in: {student.checkin_method === "kiosk" ? "Kiosk" : "Phone"}</p>
        </section>
      )}

      {isAdmin && (
        <section className={`${ui.card} grid gap-6 sm:grid-cols-2`}>
          <div className="space-y-2">
            <h2 className={ui.h2}>App PIN</h2>
            <p className={ui.muted}>
              {student.pin_set_at ? `PIN set on ${formatDate(student.pin_set_at)}.` : "No PIN yet. The student can't log in."}
              {locked && " Locked after 5 wrong attempts. Resetting the PIN unlocks it."}
            </p>
            <PinPanel studentId={id} hasPin={!!student.pin_set_at} />
            <div className="border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <SendLoginPanel studentId={id} sentAt={(student as { login_sent_at?: string | null }).login_sent_at ?? null} />
            </div>
          </div>
          <div className="space-y-2">
            <h2 className={ui.h2}>Phones ({(devices ?? []).length} of 3)</h2>
            {(devices ?? []).length === 0 ? (
              <p className={ui.muted}>No phone yet. Each phone the student logs in on is added here, up to 3.</p>
            ) : (
              <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
                {(devices ?? []).map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">{d.name ?? "Phone"}</span>
                      <span className={`${ui.muted} block text-xs`}>since {formatDate(d.registered_at)}</span>
                    </span>
                    <form action={removeStudentDevice.bind(null, id, d.id)}>
                      <button className="text-sm font-semibold text-red-600 underline">Remove</button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
            <p className={ui.muted}>Remove a lost or old phone so the student can log in on a new one. A phone can belong to one student only.</p>
            {(devices ?? []).length > 1 && (
              <form action={resetStudentPhone.bind(null, id)}>
                <button className={ui.buttonDanger}>Remove all phones</button>
              </form>
            )}
          </div>
          <div className="space-y-2 sm:col-span-2">
            <h2 className={ui.h2}>Face</h2>
            <p className={ui.muted}>
              {faceCount
                ? `${faceCount} photo${faceCount === 1 ? "" : "s"} registered.${faceCount < 3 ? " Add at least 3 for reliable matching." : ""}`
                : "No face registered yet."}
              {faceRequest && (
                <>
                  {" "}
                  <Link href="/admin/faces" className="font-semibold text-blue-600 underline dark:text-blue-300">
                    The student registered their face: review it
                  </Link>
                </>
              )}
            </p>
            <Link href={`/admin/students/${id}/face`} className={ui.buttonSecondary}>
              {faceCount ? "Manage face photos" : "Register face"}
            </Link>
          </div>
        </section>
      )}

      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-3`}>Recent attendance</h2>
        {recs.length === 0 ? (
          <p className={ui.muted}>No attendance yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={ui.table}>
              <thead>
                <tr>
                  <th className={ui.th}>Date</th>
                  <th className={ui.th}>Batch</th>
                  <th className={ui.th}>Status</th>
                  <th className={ui.th}>Time</th>
                  <th className={ui.th}>Method</th>
                  <th className={ui.th}>Reason</th>
                  <th className={ui.th}>Distance</th>
                  <th className={ui.th}>Face match</th>
                  <th className={ui.th}>Selfie</th>
                </tr>
              </thead>
              <tbody>
                {recs.map((r) => (
                  <tr key={r.id}>
                    <td className={ui.td}>{formatDate(r.batch_sessions.session_date)}</td>
                    <td className={ui.td}>{r.batch_sessions.batches.name}</td>
                    <td className={ui.td}>
                      {r.status}
                      {r.guest_status && (
                        <span
                          className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${
                            r.guest_status === "approved"
                              ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200"
                              : r.guest_status === "pending"
                                ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                                : "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                          }`}
                        >
                          {r.guest_status === "approved" ? "Additional class" : r.guest_status === "pending" ? "Additional · waiting approval" : "Additional · not approved"}
                        </span>
                      )}
                    </td>
                    <td className={ui.td}>{r.checked_in_at ? formatClockIST(r.checked_in_at) : "—"}</td>
                    <td className={ui.td}>{r.method}</td>
                    <td className={`${ui.td} max-w-56`}>
                      {r.note ? (
                        <>
                          {r.note}
                          {r.staff && <span className={`${ui.muted} block text-xs`}>by {r.staff.name}</span>}
                        </>
                      ) : (
                        <span className="text-zinc-400">—</span>
                      )}
                    </td>
                    <td className={ui.td}>{r.gps_distance_m != null ? `${Math.round(r.gps_distance_m)} m` : "—"}</td>
                    <td className={ui.td}>{r.face_score != null ? `${Math.round(r.face_score * 100)}%` : "—"}</td>
                    <td className={ui.td}>
                      {r.selfie_path && selfieUrls.get(r.selfie_path) ? (
                        <a href={selfieUrls.get(r.selfie_path)} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={selfieUrls.get(r.selfie_path)} alt="Check-in selfie" className="h-12 w-12 rounded object-cover" />
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

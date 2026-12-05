import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { reviewableStudentIds } from "@/lib/face-review";
import { formatClockIST, formatDate } from "@/lib/time";
import { ui } from "@/components/ui";
import { reviewFaceRequest } from "./actions";
import { SearchSelect } from "@/components/search-select";

export const metadata = { title: "Face reviews" };
export const dynamic = "force-dynamic";

type Req = {
  id: string;
  student_id: string;
  created_at: string;
  duplicate_score: number | null;
  students: { name: string; roll_no: string; student_batches: { batches: { name: string } }[] };
  dup: { name: string; roll_no: string } | null;
  face_request_photos: { photo_path: string }[];
};

const REJECT_REASONS = ["Not the student's face", "Photos too dark or blurry", "Face covered (mask, cap, hand)", "More than one person"];

export default async function FaceReviewsPage() {
  await requireStaff();
  const db = createAdminClient();
  const scope = await reviewableStudentIds(db); // null = admin (everyone)

  let pendingQ = db
    .from("face_requests")
    .select(
      "id, student_id, created_at, duplicate_score, students!face_requests_student_id_fkey(name, roll_no, student_batches(batches(name))), dup:students!face_requests_duplicate_of_fkey(name, roll_no), face_request_photos(photo_path)",
    )
    .eq("status", "pending")
    .order("created_at");
  let recentQ = db
    .from("face_requests")
    .select("id, status, note, reviewed_at, students!face_requests_student_id_fkey(name, roll_no), staff:reviewed_by(name)")
    .neq("status", "pending")
    .order("reviewed_at", { ascending: false })
    .limit(10);
  if (scope) {
    pendingQ = pendingQ.in("student_id", scope);
    recentQ = recentQ.in("student_id", scope);
  }
  const [{ data: pendingRows }, { data: recentRows }] = scope && scope.length === 0 ? [{ data: [] }, { data: [] }] : await Promise.all([pendingQ, recentQ]);
  const pending = (pendingRows ?? []) as unknown as Req[];

  // The new photos, and the student's recent check-in selfies to compare against.
  const studentIds = pending.map((r) => r.student_id);
  const { data: selfieRows } = studentIds.length
    ? await db
        .from("attendance")
        .select("student_id, selfie_path, checked_in_at")
        .in("student_id", studentIds)
        .not("selfie_path", "is", null)
        .order("checked_in_at", { ascending: false })
        .limit(60)
    : { data: [] as { student_id: string; selfie_path: string; checked_in_at: string }[] };
  const selfiesBy = new Map<string, { path: string; at: string }[]>();
  for (const r of selfieRows ?? []) {
    const list = selfiesBy.get(r.student_id) ?? [];
    if (list.length < 3) list.push({ path: r.selfie_path!, at: r.checked_in_at });
    selfiesBy.set(r.student_id, list);
  }
  const requestPaths = pending.flatMap((r) => r.face_request_photos.map((p) => p.photo_path));
  const selfiePaths = [...selfiesBy.values()].flat().map((s) => s.path);
  const [faceSigned, selfieSigned] = await Promise.all([
    requestPaths.length ? db.storage.from("faces").createSignedUrls(requestPaths, 3600) : { data: [] },
    selfiePaths.length ? db.storage.from("selfies").createSignedUrls(selfiePaths, 3600) : { data: [] },
  ]);
  const url = new Map<string, string>();
  for (const s of [...(faceSigned.data ?? []), ...(selfieSigned.data ?? [])]) if (s.path && s.signedUrl) url.set(s.path, s.signedUrl);

  const recent = (recentRows ?? []) as unknown as {
    id: string;
    status: "approved" | "rejected";
    note: string | null;
    reviewed_at: string | null;
    students: { name: string; roll_no: string } | null;
    staff: { name: string } | null;
  }[];

  return (
    <div className="space-y-6">
      <div>
        <h1 className={ui.h1}>Face reviews</h1>
        <p className={`${ui.muted} mt-1`}>
          Faces students registered themselves. Approve only if the photos clearly show that student. Compare them with
          their recent check-in selfies, or with the student in class. Approved faces are used for check-in.
          {scope ? " You see students of your own batches." : ""}
        </p>
      </div>

      {pending.length === 0 ? (
        <p className={`${ui.card} ${ui.muted}`}>Nothing to review right now.</p>
      ) : (
        pending.map((r) => {
          const selfies = selfiesBy.get(r.student_id) ?? [];
          return (
            <section key={r.id} className={`${ui.card} space-y-4`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <Link href={`/admin/students/${r.student_id}`} className="font-display text-lg font-bold underline">
                    {r.students.name}
                  </Link>
                  <span className={`${ui.muted} ml-2`}>#{r.students.roll_no}</span>
                  <p className={ui.muted}>{r.students.student_batches.map((b) => b.batches.name).join(", ") || "No batch"}</p>
                </div>
                <span className={ui.muted}>Sent {formatClockIST(r.created_at)} · {formatDate(r.created_at)}</span>
              </div>

              {r.dup && (
                <p className={ui.error}>
                  ⚠ This face looks like <b>{r.dup.name}</b> (#{r.dup.roll_no}),{" "}
                  {r.duplicate_score != null ? `${Math.round(r.duplicate_score * 100)}% match` : "a close match"}. One person
                  must not be registered as two students. Approve only if they are different people (e.g. twins).
                </p>
              )}

              <div className="flex flex-wrap gap-6">
                <div>
                  <p className={`${ui.label} mb-2`}>New photos</p>
                  <div className="flex gap-2">
                    {r.face_request_photos.map((ph) =>
                      url.get(ph.photo_path) ? (
                        <a key={ph.photo_path} href={url.get(ph.photo_path)} target="_blank" rel="noreferrer">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={url.get(ph.photo_path)} alt="Registration photo" className="h-32 w-28 rounded-xl object-cover" />
                        </a>
                      ) : null,
                    )}
                  </div>
                </div>
                <div>
                  <p className={`${ui.label} mb-2`}>Recent check-in selfies</p>
                  {selfies.length === 0 ? (
                    <p className={`${ui.muted} max-w-48`}>None yet. Compare with the student in class instead.</p>
                  ) : (
                    <div className="flex gap-2">
                      {selfies.map((s) =>
                        url.get(s.path) ? (
                          <a key={s.path} href={url.get(s.path)} target="_blank" rel="noreferrer" title={formatDate(s.at)}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={url.get(s.path)} alt="Check-in selfie" className="h-32 w-28 rounded-xl object-cover" />
                          </a>
                        ) : null,
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <form action={reviewFaceRequest}>
                  <input type="hidden" name="request_id" value={r.id} />
                  <button name="decision" value="approve" className={ui.button}>Approve face</button>
                </form>
                <form action={reviewFaceRequest} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="request_id" value={r.id} />
                  <div>
                    <label className={ui.label} htmlFor={`note-${r.id}`}>Reason (shown to the student)</label>
                    <SearchSelect
                      id={`note-${r.id}`}
                      name="note"
                      defaultValue={REJECT_REASONS[0]}
                      options={REJECT_REASONS.map((x) => ({ value: x, label: x }))}
                    />
                  </div>
                  <button name="decision" value="reject" className={ui.buttonDanger}>Reject</button>
                </form>
              </div>
            </section>
          );
        })
      )}

      {recent.length > 0 && (
        <section className={ui.card}>
          <h2 className={`${ui.h2} mb-2`}>Recently reviewed</h2>
          <ul className="divide-y divide-zinc-100 text-sm dark:divide-zinc-800">
            {recent.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {r.students?.name} <span className={ui.muted}>#{r.students?.roll_no}</span>
                </span>
                <span className={r.status === "approved" ? "text-green-700 dark:text-green-400" : "text-red-700 dark:text-red-400"}>
                  {r.status === "approved" ? "Approved" : `Rejected${r.note ? `: ${r.note}` : ""}`}
                  {r.staff ? ` · by ${r.staff.name}` : ""}
                  {r.reviewed_at ? ` · ${formatDate(r.reviewed_at)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

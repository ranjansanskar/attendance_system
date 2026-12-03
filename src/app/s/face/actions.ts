"use server";

import { revalidatePath } from "next/cache";
import { requireStudent } from "@/lib/student-session";
import { createAdminClient } from "@/lib/supabase/admin";
import { countEnrolled, decodeJpeg, getFaceSettings, isValidEmbedding, similarity, similarityFromL2, toVector } from "@/lib/face";

/** Photos a student takes of themselves (each with a blink check). Keep in sync with register-face.tsx. */
const SELF_PHOTOS = 3;
/** Another student's face this similar is flagged to the reviewer as a possible duplicate. */
const DUPLICATE_MARGIN = 0.1;

export type SubmitFaceResult = { ok: true } | { ok: false; error: string };

/**
 * A student registers their own face: 3 blink-checked photos. Saved as a request for a teacher of their
 * batch (or an admin) to review; not used for check-in until approved.
 */
export async function submitFaceRequest(photos: { embedding: number[]; selfie: string }[]): Promise<SubmitFaceResult> {
  const { student } = await requireStudent();
  if (!Array.isArray(photos) || photos.length !== SELF_PHOTOS) return { ok: false, error: "Take all 3 photos, then send." };

  const db = createAdminClient();
  const [{ mode, threshold }, enrolled, { data: pending }] = await Promise.all([
    getFaceSettings(db),
    countEnrolled(db, student.id),
    db.from("face_requests").select("id").eq("student_id", student.id).eq("status", "pending").maybeSingle(),
  ]);
  if (mode === "off") return { ok: false, error: "Face check is turned off at the institute, so there's nothing to register." };
  if (enrolled > 0) return { ok: false, error: "Your face is already registered." };
  if (pending) return { ok: false, error: "Your photos are already waiting for review." };

  const jpegs: Buffer[] = [];
  for (const p of photos) {
    if (!isValidEmbedding(p?.embedding)) return { ok: false, error: "Couldn't read your face in one photo. Try again." };
    const jpeg = decodeJpeg(p.selfie);
    if (!jpeg) return { ok: false, error: "One photo couldn't be read. Try again." };
    jpegs.push(jpeg);
  }

  // All three photos must be the same person.
  for (let i = 1; i < photos.length; i++) {
    if (similarity(photos[0].embedding, photos[i].embedding) < threshold) {
      return {
        ok: false,
        error: "The photos don't look like the same person. Take all 3 yourself, in good light, and try again.",
      };
    }
  }

  // Flag (don't block) a face that looks like another registered student; the reviewer decides.
  const { data: nearest } = await db.rpc("nearest_faces", {
    query: toVector(photos[0].embedding),
    exclude_student: student.id,
    max_results: 1,
  });
  const top = (nearest as { student_id: string; l2: number }[] | null)?.[0];
  const topScore = top ? similarityFromL2(top.l2) : 0;
  const duplicate = top && topScore >= Math.min(0.95, threshold + DUPLICATE_MARGIN);

  const { data: request, error } = await db
    .from("face_requests")
    .insert({
      student_id: student.id,
      duplicate_of: duplicate ? top.student_id : null,
      duplicate_score: duplicate ? topScore : null,
    })
    .select("id")
    .single();
  if (error || !request) {
    return { ok: false, error: error?.code === "23505" ? "Your photos are already waiting for review." : "Couldn't send your photos. Try again." };
  }

  const uploaded: string[] = [];
  const stamp = Date.now();
  for (let i = 0; i < photos.length; i++) {
    const path = `requests/${student.id}/${stamp}-${i + 1}.jpg`;
    const up = await db.storage.from("faces").upload(path, jpegs[i], { contentType: "image/jpeg" });
    const row = up.error
      ? { error: up.error }
      : await db.from("face_request_photos").insert({ request_id: request.id, embedding: toVector(photos[i].embedding), photo_path: path });
    if (up.error || row.error) {
      if (uploaded.length || !up.error) await db.storage.from("faces").remove(up.error ? uploaded : [...uploaded, path]);
      await db.from("face_requests").delete().eq("id", request.id);
      return { ok: false, error: "Couldn't upload your photos. Check your internet and try again." };
    }
    uploaded.push(path);
  }

  revalidatePath("/s");
  return { ok: true };
}

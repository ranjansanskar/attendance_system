"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { bestMatch, decodeJpeg, getFaceSettings, isValidEmbedding, loadEmbeddings, similarityFromL2, toVector } from "@/lib/face";

const MAX_ENROLLMENT_PHOTOS = 8;
/** Another student's face this similar means it's probably the same person. */
const DUPLICATE_MARGIN = 0.1;

export type EnrollResult = { ok: true; count: number } | { ok: false; error: string; canForce?: boolean };

/**
 * Saves one enrollment photo + embedding. Rejects a photo that doesn't match this student's earlier
 * photos, and warns (overridable, e.g. for twins) when the face matches a different student.
 */
export async function enrollFace(
  studentId: string,
  embedding: number[],
  photo: string,
  force = false,
): Promise<EnrollResult> {
  await requireAdmin();
  if (!isValidEmbedding(embedding)) return { ok: false, error: "Couldn't read the face. Try again." };
  const jpeg = decodeJpeg(photo);
  if (!jpeg) return { ok: false, error: "Couldn't read the photo. Try again." };

  const db = createAdminClient();
  const { threshold } = await getFaceSettings(db);
  const enrolled = (await loadEmbeddings(db, studentId)).filter((e) => e.source === "enrollment");

  if (enrolled.length >= MAX_ENROLLMENT_PHOTOS) {
    return { ok: false, error: `Already ${MAX_ENROLLMENT_PHOTOS} photos. Delete the face data to start over.` };
  }
  if (enrolled.length > 0) {
    const score = bestMatch(embedding, enrolled);
    if (score < threshold) {
      return {
        ok: false,
        error: `This doesn't look like the same person as the earlier photos (match ${Math.round(score * 100)}%). Check it's the right student, or delete the face data and start over.`,
      };
    }
  }

  if (!force) {
    const { data: nearest } = await db.rpc("nearest_faces", {
      query: toVector(embedding),
      exclude_student: studentId,
      max_results: 1,
    });
    const top = (nearest as { student_id: string; l2: number }[] | null)?.[0];
    if (top) {
      const score = similarityFromL2(top.l2);
      if (score >= Math.min(0.95, threshold + DUPLICATE_MARGIN)) {
        const { data: other } = await db.from("students").select("name, roll_no").eq("id", top.student_id).single();
        return {
          ok: false,
          canForce: true,
          error: `This face looks like ${other?.name ?? "another student"} (#${other?.roll_no ?? "?"}), match ${Math.round(score * 100)}%. One person must not be registered as two students. Save anyway only if they are different people (e.g. twins).`,
        };
      }
    }
  }

  const path = `${studentId}/${Date.now()}.jpg`;
  const up = await db.storage.from("faces").upload(path, jpeg, { contentType: "image/jpeg" });
  if (up.error) return { ok: false, error: `Photo upload failed: ${up.error.message}` };

  const { error } = await db
    .from("face_embeddings")
    .insert({ student_id: studentId, embedding: toVector(embedding), source: "enrollment", photo_path: path });
  if (error) {
    await db.storage.from("faces").remove([path]);
    return { ok: false, error: error.message };
  }

  revalidatePath(`/admin/students/${studentId}`);
  revalidatePath(`/admin/students/${studentId}/face`);
  return { ok: true, count: enrolled.length + 1 };
}

/** Deletes all face data (photos + embeddings, including learned ones) for a student. */
export async function deleteFaceData(studentId: string) {
  await requireAdmin();
  const db = createAdminClient();
  const { data } = await db.from("face_embeddings").select("photo_path").eq("student_id", studentId);
  const paths = (data ?? []).map((r) => r.photo_path).filter((p): p is string => !!p);
  if (paths.length) await db.storage.from("faces").remove(paths);
  await db.from("face_embeddings").delete().eq("student_id", studentId);
  revalidatePath(`/admin/students/${studentId}`);
  revalidatePath(`/admin/students/${studentId}/face`);
}

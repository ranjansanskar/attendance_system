"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireTop } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { rollKey } from "@/lib/roll";

/*
 * Permanent deletes (boss and director only). Everything linked goes with the record (database cascades): a student's
 * batches, attendance, alerts, phones, face data and messages; a batch's classes, their attendance, teachers and
 * guests. Photo files in storage (check-in selfies, face photos) are removed here first.
 * Marking a student inactive is the gentle alternative: it keeps old reports.
 */

export type DeleteResult = { ok?: string; error?: string };

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function removeFiles(db: SupabaseClient, bucket: string, paths: (string | null)[]) {
  const list = [...new Set(paths.filter((p): p is string => !!p))];
  for (const part of chunk(list, 100)) await db.storage.from(bucket).remove(part);
  return list.length;
}

async function studentFiles(db: SupabaseClient, ids: string[]) {
  const selfies: (string | null)[] = [];
  const faces: (string | null)[] = [];
  for (const part of chunk(ids, 100)) {
    const [{ data: att }, { data: emb }, { data: req }] = await Promise.all([
      db.from("attendance").select("selfie_path").in("student_id", part).not("selfie_path", "is", null),
      db.from("face_embeddings").select("photo_path").in("student_id", part).not("photo_path", "is", null),
      db.from("face_requests").select("face_request_photos(photo_path)").in("student_id", part),
    ]);
    selfies.push(...(att ?? []).map((r) => r.selfie_path as string));
    faces.push(...(emb ?? []).map((r) => r.photo_path as string));
    for (const r of (req ?? []) as { face_request_photos: { photo_path: string }[] }[]) faces.push(...r.face_request_photos.map((p) => p.photo_path));
  }
  return { selfies, faces };
}

function refresh() {
  revalidatePath("/admin");
  revalidatePath("/admin/students");
  revalidatePath("/admin/batches");
  revalidatePath("/admin/reports");
}

/** One student, from their page. `typed` must be their roll number (dots, spaces and capitals don't matter). */
export async function deleteStudent(id: string, typed: string): Promise<DeleteResult> {
  await requireTop();
  if (!z.string().uuid().safeParse(id).success) return { error: "Unknown student." };
  const db = createAdminClient();
  const { data: st } = await db.from("students").select("id, name, roll_no").eq("id", id).maybeSingle();
  if (!st) return { error: "This student was already deleted." };
  if (rollKey(typed) !== rollKey(st.roll_no)) return { error: `Type the roll number ${st.roll_no} to confirm.` };
  const files = await studentFiles(db, [id]);
  const { error } = await db.from("students").delete().eq("id", id);
  if (error) return { error: error.message };
  await removeFiles(db, "selfies", files.selfies);
  await removeFiles(db, "faces", files.faces);
  refresh();
  return { ok: `${st.name} (${st.roll_no}) and all their data were deleted.` };
}

/** Several students, from the Students page. `typed` must be "DELETE". */
export async function deleteStudents(ids: string[], typed: string): Promise<DeleteResult> {
  await requireTop();
  const p = z.array(z.string().uuid()).min(1).max(2000).safeParse(ids);
  if (!p.success) return { error: "Select the students to delete." };
  if (typed.trim().toUpperCase() !== "DELETE") return { error: "Type DELETE to confirm." };
  const db = createAdminClient();
  const files = await studentFiles(db, p.data);
  let deleted = 0;
  for (const part of chunk(p.data, 100)) {
    const { data, error } = await db.from("students").delete().in("id", part).select("id");
    if (error) return { error: `Stopped after ${deleted}: ${error.message}` };
    deleted += data?.length ?? 0;
  }
  await removeFiles(db, "selfies", files.selfies);
  await removeFiles(db, "faces", files.faces);
  refresh();
  return { ok: `Deleted ${deleted} student${deleted === 1 ? "" : "s"} and all their data.` };
}

/** A batch, from its page. `typed` must be the batch name. Students stay; only their membership goes. */
export async function deleteBatch(id: string, typed: string): Promise<DeleteResult> {
  await requireTop();
  if (!z.string().uuid().safeParse(id).success) return { error: "Unknown batch." };
  const db = createAdminClient();
  const { data: b } = await db.from("batches").select("id, name").eq("id", id).maybeSingle();
  if (!b) return { error: "This batch was already deleted." };
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  if (norm(typed) !== norm(b.name)) return { error: `Type the batch name "${b.name}" to confirm.` };

  const { data: sessions } = await db.from("batch_sessions").select("id").eq("batch_id", id);
  const selfies: string[] = [];
  for (const part of chunk((sessions ?? []).map((s) => s.id as string), 100)) {
    const { data } = await db.from("attendance").select("selfie_path").in("session_id", part).not("selfie_path", "is", null);
    selfies.push(...(data ?? []).map((r) => r.selfie_path as string));
  }
  const { error } = await db.from("batches").delete().eq("id", id);
  if (error) return { error: error.message };
  await removeFiles(db, "selfies", selfies);
  refresh();
  return { ok: `Batch ${b.name} and its attendance were deleted.` };
}

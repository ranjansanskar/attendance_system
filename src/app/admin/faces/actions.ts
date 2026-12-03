"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { canReviewStudent } from "@/lib/face-review";

/**
 * Approve or reject a face a student registered themselves. Teachers can review students of their own
 * batches; admins anyone. Approved photos become the student's registered face (same as an admin registration).
 */
export async function reviewFaceRequest(formData: FormData) {
  const { staff } = await requireStaff();
  const p = z
    .object({ request_id: z.string().uuid(), decision: z.enum(["approve", "reject"]), note: z.string().trim().max(200).optional() })
    .safeParse({ request_id: formData.get("request_id"), decision: formData.get("decision"), note: formData.get("note") || undefined });
  if (!p.success) return;

  const db = createAdminClient();
  const { data: req } = await db.from("face_requests").select("id, student_id, status").eq("id", p.data.request_id).maybeSingle();
  if (!req || req.status !== "pending" || !(await canReviewStudent(db, req.student_id))) return;

  const { data: photos } = await db.from("face_request_photos").select("id, embedding, photo_path").eq("request_id", req.id);
  const reviewed = { reviewed_by: staff.id, reviewed_at: new Date().toISOString() };

  if (p.data.decision === "approve") {
    const { data: student } = await db.from("students").select("active").eq("id", req.student_id).single();
    if (!student?.active || !photos?.length) return;
    // Claim the request first so two reviewers can't both copy the photos.
    const { data: claimed } = await db
      .from("face_requests")
      .update({ status: "approved", ...reviewed })
      .eq("id", req.id)
      .eq("status", "pending")
      .select("id");
    if (!claimed?.length) return;
    const { error } = await db.from("face_embeddings").insert(
      photos.map((ph) => ({ student_id: req.student_id, embedding: ph.embedding, source: "enrollment", photo_path: ph.photo_path })),
    );
    if (error) {
      await db.from("face_requests").update({ status: "pending", reviewed_by: null, reviewed_at: null }).eq("id", req.id);
      return;
    }
    // The photos now belong to the registered face; the request keeps only its decision.
    await db.from("face_request_photos").delete().eq("request_id", req.id);
  } else {
    const { data: claimed } = await db
      .from("face_requests")
      .update({ status: "rejected", note: p.data.note ?? null, ...reviewed })
      .eq("id", req.id)
      .eq("status", "pending")
      .select("id");
    if (!claimed?.length) return;
    const paths = (photos ?? []).map((ph) => ph.photo_path);
    if (paths.length) await db.storage.from("faces").remove(paths);
    await db.from("face_request_photos").delete().eq("request_id", req.id);
  }

  revalidatePath("/admin/faces");
  revalidatePath("/admin");
  revalidatePath(`/admin/students/${req.student_id}`);
}

import { NextResponse } from "next/server";
import { z } from "zod";
import { allowedBatchIds, kioskAccount } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordCheckin } from "@/lib/checkin";
import { bestMatch, decodeJpeg, getFaceSettings, isValidEmbedding, loadEmbeddings, maybeLearn } from "@/lib/face";
import { nowIST } from "@/lib/time";

const Body = z.object({
  student_id: z.string().uuid(),
  /** The batch the name was tapped under (several batches can be open at once). */
  batch_id: z.string().uuid().nullable().optional(),
  face: z.object({
    embedding: z.array(z.number()),
    selfie: z.string().max(600_000),
    blink: z.boolean(),
    real: z.number().nullable().optional(),
    live: z.number().nullable().optional(),
  }),
});

function fail(error: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error, ...extra }, { status });
}

/**
 * Kiosk check-in (students without a smartphone): tapped name + face + blink, on an institute device.
 * The face check is always required here, whatever the phone setting, because the kiosk has no
 * registered phone to prove who the student is.
 */
export async function POST(request: Request) {
  const account = await kioskAccount();
  if (!account) return fail("Kiosk is logged out. Ask the office to log in again.", 401);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.");
  // A teacher's login checks students in to that teacher's own batches only.
  if (account.role === "teacher") {
    const mine = await allowedBatchIds();
    if (!parsed.data.batch_id || !mine?.includes(parsed.data.batch_id)) return fail("This kiosk is open with a teacher's login: only their own batches can check in here.", 403);
  }
  const { student_id, face } = parsed.data;

  const db = createAdminClient();
  const { data: student } = await db.from("students").select("id, active").eq("id", student_id).maybeSingle();
  if (!student?.active) return fail("Student not found.");

  const stored = await loadEmbeddings(db, student.id);
  if (!stored.some((s) => s.source === "enrollment")) {
    return fail("Your face isn't registered yet. Ask the teacher to mark your attendance.");
  }
  if (!isValidEmbedding(face.embedding)) return fail("Couldn't read your face. Try again.", 400, { retryFace: true });
  if (!face.blink) return fail("We couldn't see you blink. Try again.", 400, { retryFace: true });
  const jpeg = decodeJpeg(face.selfie);
  if (!jpeg) return fail("Couldn't read the photo. Try again.", 400, { retryFace: true });

  const { threshold } = await getFaceSettings(db);
  const score = bestMatch(face.embedding, stored);
  if (score < threshold) {
    return fail("Your face didn't match this name. Make sure you tapped your own name, then try again, or ask the teacher.", 400, {
      retryFace: true,
      score,
    });
  }

  const path = `${nowIST().date}/${student.id}/kiosk-${Date.now()}.jpg`;
  const up = await db.storage.from("selfies").upload(path, jpeg, { contentType: "image/jpeg" });
  const selfiePath = up.error ? null : path;

  const outcome = await recordCheckin(db, {
    studentId: student.id,
    method: "kiosk",
    batchId: parsed.data.batch_id ?? null,
    faceScore: score,
    selfiePath,
    faceMeta: { blink: true, real: face.real ?? null, live: face.live ?? null },
  });

  if (outcome.ok && !outcome.alreadyMarked) {
    await maybeLearn(db, student.id, face.embedding, score, threshold, stored);
  } else if (selfiePath) {
    await db.storage.from("selfies").remove([selfiePath]);
  }
  return NextResponse.json(outcome, { status: outcome.ok ? 200 : 400 });
}

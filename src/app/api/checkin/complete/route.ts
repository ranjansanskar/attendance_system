import { NextResponse } from "next/server";
import { z } from "zod";
import { getStudent } from "@/lib/student-session";
import { createAdminClient } from "@/lib/supabase/admin";
import { readTicket } from "@/lib/checkin-ticket";
import { recordCheckin } from "@/lib/checkin";
import { bestMatch, decodeJpeg, getFaceSettings, isValidEmbedding, loadEmbeddings, maybeLearn } from "@/lib/face";
import { nowIST } from "@/lib/time";
import { attendanceStreak } from "@/lib/streak";

const Body = z.object({
  ticket: z.string().min(1).max(2000),
  face: z
    .object({
      embedding: z.array(z.number()),
      selfie: z.string().max(600_000),
      blink: z.boolean(),
      real: z.number().nullable().optional(),
      live: z.number().nullable().optional(),
    })
    .optional(),
});

function fail(error: string, status = 400, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, error, ...extra }, { status });
}

/** Step 2 of phone check-in: verify the selfie (when required) and record attendance. */
export async function POST(request: Request) {
  const ctx = await getStudent();
  if (!ctx) return fail("Please log in again.", 401);

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.");
  const { ticket, face } = parsed.data;

  const t = readTicket(ticket, ctx.student.id, ctx.deviceId);
  if (!t) return fail("Check-in timed out. Scan the QR code again.");

  const db = createAdminClient();
  // Decide on the server whether a face check is needed — never trust the phone to skip it.
  const settings = await getFaceSettings(db);
  const stored = settings.mode === "off" ? [] : await loadEmbeddings(db, ctx.student.id);
  const enrolled = stored.some((s) => s.source === "enrollment");
  if (settings.mode === "required" && !enrolled) {
    return fail("Your face isn't registered yet. Ask the office to register your face, then check in.");
  }
  const needsFace = settings.mode !== "off" && enrolled;
  // "Only for students with a registered face": a student without one is marked on QR + location alone,
  // and the success screen tells them to get their face registered.
  const faceNotRegistered = settings.mode === "if_enrolled" && !enrolled;

  let faceScore: number | null = null;
  let selfiePath: string | null = null;
  let faceMeta: Record<string, unknown> | null = null;

  if (needsFace) {
    if (!face) return fail("A selfie is needed to check in.", 400, { needsFace: true });
    if (!isValidEmbedding(face.embedding)) return fail("Couldn't read your face. Try again.", 400, { retryFace: true });
    if (!face.blink) return fail("We couldn't see you blink. Try again and blink once.", 400, { retryFace: true });
    const jpeg = decodeJpeg(face.selfie);
    if (!jpeg) return fail("Couldn't read the selfie. Try again.", 400, { retryFace: true });

    faceScore = bestMatch(face.embedding, stored);
    if (faceScore < settings.threshold) {
      return fail(
        "Your face didn't match. Face the camera in good light, remove anything covering your face, and try again. If it keeps failing, ask the teacher.",
        400,
        { retryFace: true, score: faceScore },
      );
    }

    const path = `${nowIST().date}/${ctx.student.id}/${Date.now()}.jpg`;
    const up = await db.storage.from("selfies").upload(path, jpeg, { contentType: "image/jpeg" });
    if (!up.error) selfiePath = path;
    faceMeta = { blink: true, real: face.real ?? null, live: face.live ?? null };
  }

  const outcome = await recordCheckin(db, {
    studentId: ctx.student.id,
    method: "phone",
    gpsDistanceM: t.gps,
    batchId: t.bid,
    faceScore,
    selfiePath,
    faceMeta,
  });

  if (outcome.ok && !outcome.alreadyMarked && needsFace && face && faceScore !== null) {
    await maybeLearn(db, ctx.student.id, face.embedding, faceScore, settings.threshold, stored);
  } else if (selfiePath) {
    // Nothing was recorded with this selfie (already marked, or refused): don't keep it.
    await db.storage.from("selfies").remove([selfiePath]);
  }

  if (!outcome.ok) return NextResponse.json(outcome, { status: 400 });
  // Extras for the success screen: classes in a row, and whether the face was actually checked.
  const streak = await attendanceStreak(db, ctx.student.id).catch(() => null);
  return NextResponse.json({ ...outcome, streak, faceChecked: needsFace, faceNotRegistered });
}

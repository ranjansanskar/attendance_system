import { NextResponse } from "next/server";
import { z } from "zod";
import { getStudent } from "@/lib/student-session";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyQrToken } from "@/lib/qr";
import { distanceMetres } from "@/lib/geo";
import { findCurrentBatch } from "@/lib/checkin";
import { countEnrolled, getFaceSettings } from "@/lib/face";
import { issueTicket } from "@/lib/checkin-ticket";
import { locationForBatch } from "@/lib/centre";

const Body = z.object({
  token: z.string().min(1).max(100),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  accuracy: z.number().min(0).nullable().optional(),
});

/** GPS error allowance: up to 50 m of the phone's reported accuracy is forgiven. */
const MAX_ACCURACY_ALLOWANCE_M = 50;

function fail(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

/**
 * Step 1 of phone check-in: QR code + location + open batch. On success returns a 2-minute ticket
 * and whether a selfie is needed (step 2: /api/checkin/complete).
 */
export async function POST(request: Request) {
  const ctx = await getStudent();
  if (!ctx) return fail("Please log in again.", 401);

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid request.");
  const { token, lat, lng, accuracy } = parsed.data;

  const qr = verifyQrToken(token);
  if (!qr) {
    return fail("This QR code has expired. Scan the code on the screen again.");
  }

  const db = createAdminClient();

  // The batch decides where the student must be: its centre. Fail early (before the selfie) if there's no batch.
  const current = await findCurrentBatch(db, ctx.student.id, new Date(), qr.batchId);
  if ("error" in current) return fail(current.error);

  const place = await locationForBatch(db, current.batch.id);
  let gpsDistanceM: number | null = null;
  if (place?.latitude != null && place.longitude != null) {
    if (lat == null || lng == null) {
      return fail("Location is needed to check in. Allow location access for this site and try again.");
    }
    gpsDistanceM = Math.round(distanceMetres(lat, lng, place.latitude, place.longitude));
    const allowance = Math.min(accuracy ?? 0, MAX_ACCURACY_ALLOWANCE_M);
    if (gpsDistanceM - allowance > place.radius_m) {
      return fail(
        `You appear to be ${gpsDistanceM} m from ${place.name}, where ${current.batch.name} meets. Check in from inside that centre. If you are inside, turn on precise location and try again.`,
      );
    }
  }

  const face = await getFaceSettings(db);
  const enrolled = face.mode === "off" ? 0 : await countEnrolled(db, ctx.student.id);
  if (face.mode === "required" && enrolled === 0) {
    return fail("Your face isn't registered yet. Ask the office to register your face, then check in.");
  }

  return NextResponse.json({
    ok: true,
    ticket: issueTicket(ctx.student.id, ctx.deviceId, gpsDistanceM, qr.batchId),
    needsFace: face.mode !== "off" && enrolled > 0,
    batchName: current.batch.name,
    // "pending": not one of the student's batches and no teacher added them, so the phone asks them to confirm.
    guest: current.guest,
  });
}

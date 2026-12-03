import "server-only";
import { safeEqual, sign } from "@/lib/crypto";

/**
 * After the QR code and GPS pass, the student gets a short-lived ticket to finish check-in with
 * the selfie step. The QR itself expires in ≤ 30 s, which is too short for taking a selfie.
 */
const TICKET_TTL_MS = 2 * 60_000;

/** bid: the batch the scanned QR was for (null = the student's current batch). */
type Ticket = { sid: string; did: string; gps: number | null; bid: string | null; exp: number };

export function issueTicket(studentId: string, deviceId: string, gpsDistanceM: number | null, batchId: string | null = null): string {
  const body = Buffer.from(
    JSON.stringify({ sid: studentId, did: deviceId, gps: gpsDistanceM, bid: batchId, exp: Date.now() + TICKET_TTL_MS } satisfies Ticket),
  ).toString("base64url");
  return `${body}.${sign("ticket", body)}`;
}

/** Returns the ticket if it is genuine, unexpired and belongs to this student + phone. */
export function readTicket(ticket: string, studentId: string, deviceId: string): Ticket | null {
  const [body, sig] = ticket.split(".");
  if (!body || !sig || !safeEqual(sig, sign("ticket", body))) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString()) as Ticket;
    if (t.sid !== studentId || t.did !== deviceId || Date.now() > t.exp) return null;
    return { ...t, bid: t.bid ?? null };
  } catch {
    return null;
  }
}

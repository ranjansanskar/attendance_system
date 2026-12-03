import "server-only";
import { safeEqual, sign } from "@/lib/crypto";

/** A new QR code every 15 seconds. A scanned code is accepted for its own window and the next one (≤ 30 s). */
export const QR_WINDOW_MS = 15_000;

function windowAt(ms: number) {
  return Math.floor(ms / QR_WINDOW_MS);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The QR code for the current 15-second window. With `batchId`, the code is for that batch only
 * (used when several batches are open at once and the kiosk shows one code per batch); the batch id is
 * part of the signature, so it can't be swapped.
 *   general:  <window>.<sig>
 *   batch:    <window>.<batchId>.<sig>
 */
export function currentQrToken(batchId: string | null = null, now = Date.now()) {
  const w = windowAt(now);
  const sig = sign("qr", batchId ? `${w}:${batchId}` : String(w)).slice(0, 22);
  return {
    token: batchId ? `${w.toString(36)}.${batchId}.${sig}` : `${w.toString(36)}.${sig}`,
    expiresAt: (w + 1) * QR_WINDOW_MS,
  };
}

/** Checks a scanned code. Returns null if it's fake or expired, else the batch it is for (null = any batch). */
export function verifyQrToken(token: string, now = Date.now()): { batchId: string | null } | null {
  const parts = token.split(".");
  if (parts.length !== 2 && parts.length !== 3) return null;
  const wPart = parts[0];
  const batchId = parts.length === 3 ? parts[1] : null;
  const sig = parts[parts.length - 1];
  if (!wPart || !sig || (batchId !== null && !UUID.test(batchId))) return null;
  const w = parseInt(wPart, 36);
  if (!Number.isFinite(w)) return null;
  const current = windowAt(now);
  if (w !== current && w !== current - 1) return null;
  const expected = sign("qr", batchId ? `${w}:${batchId}` : String(w)).slice(0, 22);
  return safeEqual(sig, expected) ? { batchId } : null;
}

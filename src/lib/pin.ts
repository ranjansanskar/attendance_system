import "server-only";
import { verifyPin } from "@/lib/crypto";
import { defaultPinFromPhone } from "@/lib/phone";

/** True while the student still uses the default PIN (first 6 digits of the parent's phone). */
export async function usesDefaultPin(parentPhone: string, pinHash: string | null): Promise<boolean> {
  const pin = defaultPinFromPhone(parentPhone);
  return !!pin && !!pinHash && (await verifyPin(pin, pinHash));
}

/** PINs anyone could guess: one repeated digit, or a straight run up or down (123456, 654321, 890123). */
export function isEasyPin(pin: string): boolean {
  if (/^(\d)\1+$/.test(pin)) return true;
  const up = "01234567890123456789";
  const down = "98765432109876543210";
  return up.includes(pin) || down.includes(pin);
}

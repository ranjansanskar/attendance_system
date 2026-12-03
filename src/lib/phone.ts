/**
 * Normalises an Indian (or international) phone number to E.164, e.g. "98765 43210" → "+919876543210".
 * Returns null if it can't be understood.
 */
export function normalizePhone(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, "");
  let e164: string;
  if (raw.startsWith("+")) e164 = `+${digits}`;
  else if (digits.length === 10) e164 = `+91${digits}`;
  else if (digits.length === 11 && digits.startsWith("0")) e164 = `+91${digits.slice(1)}`;
  else if (digits.length === 12 && digits.startsWith("91")) e164 = `+${digits}`;
  else return null;
  return /^\+[1-9]\d{7,14}$/.test(e164) ? e164 : null;
}

/**
 * Default PIN for a newly registered student: the first 6 digits of the parent's mobile number, without the
 * country code. "+919876543210" → "987654". Indian numbers drop the 91; other numbers use the digits after
 * their "+" (the country code can't be told apart reliably). Returns null if there aren't 6 digits.
 */
export function defaultPinFromPhone(e164: string): string | null {
  const digits = e164.replace(/[^\d]/g, "");
  const national = e164.startsWith("+91") && digits.length === 12 ? digits.slice(2) : digits;
  const pin = national.slice(0, 6);
  return /^\d{6}$/.test(pin) ? pin : null;
}

/** Readable form of a stored number: "+919876543210" → "+91 98765 43210". Other numbers are returned as stored. */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** Roll number with only letters and digits, upper case: "aemb.stib 1201c" → "AEMBSTIB1201C". */
export function rollKey(roll: string): string {
  return roll.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * Finds a student by roll number, ignoring dots, spaces, dashes and capitals. An exact match wins; otherwise the
 * one student whose roll number has the same letters and digits. If two students would match (e.g. AB.12 and AB12),
 * nobody is returned, so a student can never get into someone else's account.
 */
export async function findStudentByRoll<T extends { roll_no: string }>(
  db: SupabaseClient,
  input: string,
  columns: string,
): Promise<T | null> {
  const typed = input.trim();
  const key = rollKey(typed);
  if (!key) return null;
  const select = columns.includes("roll_no") ? columns : `${columns}, roll_no`;

  const { data: exact } = await db.from("students").select(select).eq("roll_no", typed).maybeSingle();
  if (exact) return exact as unknown as T;

  // Same characters in order, anything (dots, spaces…) between them; then keep exact letter/digit matches.
  const pattern = key.split("").join("%");
  const { data } = await db.from("students").select(select).ilike("roll_no", pattern).limit(20);
  const matches = ((data ?? []) as unknown as T[]).filter((s) => rollKey(s.roll_no) === key);
  return matches.length === 1 ? matches[0] : null;
}

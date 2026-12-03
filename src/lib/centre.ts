import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type Centre = {
  id: string;
  name: string;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  radius_m: number;
};

/** Where a check-in must happen. No latitude/longitude = location isn't checked. */
export type CheckLocation = { name: string; latitude: number | null; longitude: number | null; radius_m: number };

/** All centres, or null if migration 0010 hasn't been run yet (the app then works as a single centre). */
export async function listCentres(db: SupabaseClient): Promise<Centre[] | null> {
  const { data, error } = await db.from("centres").select("id, name, address, latitude, longitude, radius_m").order("name");
  return error ? null : (data as Centre[]);
}

/**
 * The location a check-in for this batch is verified against: the batch's centre. Falls back to the single
 * location in Settings if centres aren't set up yet (before migration 0010) or the batch has no centre.
 */
export async function locationForBatch(db: SupabaseClient, batchId: string): Promise<CheckLocation | null> {
  const { data, error } = await db
    .from("batches")
    .select("centres(name, latitude, longitude, radius_m)")
    .eq("id", batchId)
    .maybeSingle();
  const centre = !error ? (data as unknown as { centres: CheckLocation | null } | null)?.centres : null;
  if (centre) return centre;
  const { data: s } = await db.from("app_settings").select("latitude, longitude, radius_m").eq("id", 1).single();
  return s ? { name: "the institute", latitude: s.latitude, longitude: s.longitude, radius_m: s.radius_m } : null;
}

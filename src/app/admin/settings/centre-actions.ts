"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionState } from "@/components/ui";

const optionalNumber = (min: number, max: number, label: string) =>
  z.preprocess(
    (v) => (v === "" || v == null ? null : Number(v)),
    z.number({ invalid_type_error: `${label} must be a number` }).min(min, `${label} is out of range`).max(max, `${label} is out of range`).nullable(),
  );

const CentreSchema = z.object({
  name: z.string().trim().min(1, "Enter the centre's name").max(80),
  address: z.string().trim().max(200).optional(),
  latitude: optionalNumber(-90, 90, "Latitude"),
  longitude: optionalNumber(-180, 180, "Longitude"),
  radius_m: z.coerce.number().int().min(20, "Radius must be at least 20 m").max(2000, "Radius can be at most 2000 m"),
});

function refresh() {
  revalidatePath("/admin/settings");
  revalidatePath("/admin/batches");
}

/** Adds a centre (id null) or saves changes to one. Admins only. */
export async function saveCentre(id: string | null, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = CentreSchema.safeParse({
    name: formData.get("name"),
    address: formData.get("address") || undefined,
    latitude: formData.get("latitude"),
    longitude: formData.get("longitude"),
    radius_m: formData.get("radius_m"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if ((parsed.data.latitude === null) !== (parsed.data.longitude === null)) {
    return { error: "Enter both latitude and longitude, or neither." };
  }
  const row = { ...parsed.data, address: parsed.data.address ?? null };
  const db = createAdminClient();
  const { error } = id ? await db.from("centres").update(row).eq("id", id) : await db.from("centres").insert(row);
  if (error) return { error: error.message.includes("duplicate key") ? "A centre with that name already exists." : error.message };
  refresh();
  return { ok: id ? "Centre saved." : `${row.name} added.` };
}

/** Deletes a centre that no batch uses. Admins only. */
export async function deleteCentre(id: string, _prev: ActionState): Promise<ActionState> {
  await requireAdmin();
  const db = createAdminClient();
  const { count } = await db.from("batches").select("id", { count: "exact", head: true }).eq("centre_id", id);
  if (count) return { error: `${count} batch${count === 1 ? " is" : "es are"} at this centre. Move them to another centre first.` };
  const { error } = await db.from("centres").delete().eq("id", id);
  if (error) return { error: error.message };
  refresh();
  return { ok: "Centre deleted." };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import type { ActionState } from "@/components/ui";

const optionalNumber = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v == null ? null : Number(v)), z.number().min(min).max(max).nullable());

const SettingsSchema = z.object({
  institute_name: z.string().trim().min(1).max(100),
  face_mode: z.enum(["off", "if_enrolled", "required"]),
  face_threshold: z.coerce.number().min(0.2, "Face match level must be 20–95%").max(0.95, "Face match level must be 20–95%"),
});

const LocationSchema = z.object({
  latitude: optionalNumber(-90, 90),
  longitude: optionalNumber(-180, 180),
  radius_m: z.coerce.number().int().min(20, "Radius must be at least 20 m").max(2000),
});

export async function saveSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const raw = Object.fromEntries(formData);
  // The form shows the match level as a percentage.
  const parsed = SettingsSchema.safeParse({ ...raw, face_threshold: Number(raw.face_threshold_pct) / 100 });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  // The single location is only on the form until centres are set up; never clear it when it isn't shown.
  let location = {};
  if (formData.get("has_location")) {
    const loc = LocationSchema.safeParse(raw);
    if (!loc.success) return { error: loc.error.issues[0].message };
    if ((loc.data.latitude === null) !== (loc.data.longitude === null)) {
      return { error: "Enter both latitude and longitude, or neither." };
    }
    location = loc.data;
  }
  const { error } = await supabase
    .from("app_settings")
    .update({ ...parsed.data, ...location, updated_at: new Date().toISOString() })
    .eq("id", 1);
  if (error) return { error: error.message };
  revalidatePath("/admin/settings");
  return { ok: "Settings saved." };
}

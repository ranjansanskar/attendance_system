"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { scheduleError } from "@/lib/schedule";
import { queueClassCancelled, whatsappBlocked } from "@/lib/notifications";
import { formatDate, todayIST } from "@/lib/time";
import type { ActionState } from "@/components/ui";

const time = z.string().regex(/^\d{2}:\d{2}$/, "Enter start and end times");

const RuleSchema = z.object({
  days: z.array(z.number().int().min(0).max(6)),
  start_time: time,
  end_time: time,
});

const BatchSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required").max(80),
    subject: z.string().trim().max(80).optional(),
    schedule: z.array(RuleSchema).min(1, "Add at least one timing").max(7),
    late_after_min: z.coerce.number().int().min(0).max(120),
    absent_after_min: z.coerce.number().int().min(1).max(180),
    drop_in: z.boolean(),
    // Only sent once centres are set up (migration 0010).
    centre_id: z.string().uuid("Choose the centre").optional(),
  })
  .superRefine((b, ctx) => {
    const err = scheduleError(b.schedule);
    if (err) ctx.addIssue({ code: z.ZodIssueCode.custom, message: err });
  })
  .refine((b) => b.absent_after_min >= b.late_after_min, {
    message: "Absent cutoff must be the same as or later than the late cutoff",
  });

function parseBatch(formData: FormData) {
  let schedule: unknown = [];
  try {
    schedule = JSON.parse(String(formData.get("schedule") ?? "[]"));
  } catch {
    // reported by the schema below
  }
  const parsed = BatchSchema.safeParse({
    name: formData.get("name"),
    subject: formData.get("subject") || undefined,
    schedule,
    late_after_min: formData.get("late_after_min"),
    absent_after_min: formData.get("absent_after_min"),
    drop_in: formData.get("drop_in") === "on",
    centre_id: formData.has("centre_id") ? String(formData.get("centre_id") ?? "") : undefined,
  });
  if (parsed.success) {
    // Store each rule's days in order, rules in weekday order of their first day.
    parsed.data.schedule = parsed.data.schedule
      .map((r) => ({ ...r, days: [...r.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)) }))
      .sort((a, b) => ((a.days[0] + 6) % 7) - ((b.days[0] + 6) % 7));
  }
  return parsed;
}

function dbError(message: string): ActionState {
  if (message.includes("duplicate key")) return { error: "A batch with that name already exists." };
  return { error: message };
}

export async function createBatch(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = parseBatch(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { data, error } = await supabase.from("batches").insert(parsed.data).select("id").single();
  if (error) return dbError(error.message);
  revalidatePath("/admin/batches");
  redirect(`/admin/batches/${data.id}`);
}

export async function updateBatch(id: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase } = await requireAdmin();
  const parsed = parseBatch(formData);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { error } = await supabase.from("batches").update(parsed.data).eq("id", id);
  if (error) return dbError(error.message);
  revalidatePath("/admin/batches");
  revalidatePath(`/admin/batches/${id}`);
  return { ok: "Saved." };
}

export async function setBatchActive(id: string, active: boolean) {
  const { supabase } = await requireAdmin();
  await supabase.from("batches").update({ active }).eq("id", id);
  revalidatePath("/admin/batches");
  revalidatePath(`/admin/batches/${id}`);
}

const MergeSchema = z.object({
  source_id: z.string().uuid("Pick the batch to merge in"),
  new_name: z.string().trim().max(80).optional(),
});

/**
 * Merges another batch into this one (e.g. "XII Accounts B1 (Sun)" into "XII Accounts B1 (Wed/Fri)"):
 * timings, students and past classes move over, the other batch is deleted. Optionally renames.
 */
export async function mergeBatch(targetId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = MergeSchema.safeParse({
    source_id: formData.get("source_id"),
    new_name: formData.get("new_name") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { error } = await createAdminClient().rpc("merge_batches", {
    target_id: targetId,
    source_id: parsed.data.source_id,
    new_name: parsed.data.new_name ?? null,
  });
  if (error) return dbError(error.message);
  revalidatePath("/admin/batches");
  revalidatePath(`/admin/batches/${targetId}`);
  revalidatePath("/admin");
  return { ok: "Merged. The other batch's timings, students and past attendance are now part of this batch." };
}

const SessionSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  status: z.enum(["cancelled", "holiday", "scheduled"]),
  note: z.string().trim().max(200).optional(),
});

/**
 * Cancel a class, mark a holiday, or restore it. batchId = "all" applies to every active batch.
 * A cancelled/holiday session never produces absent marks or WhatsApp alerts.
 */
export async function setSessionStatus(batchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { supabase, staff } = await requireAdmin();
  const parsed = SessionSchema.safeParse({
    date: formData.get("date"),
    status: formData.get("status"),
    note: formData.get("note") || undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { date, status, note } = parsed.data;

  let batchIds = [batchId];
  if (batchId === "all") {
    const { data } = await supabase.from("batches").select("id").eq("active", true);
    batchIds = (data ?? []).map((b) => b.id);
    if (batchIds.length === 0) return { error: "No active batches." };
  }

  const rows = batchIds.map((id) => ({ batch_id: id, session_date: date, status, note: note ?? null }));
  const { error } = await supabase.from("batch_sessions").upsert(rows, { onConflict: "batch_id,session_date" });
  if (error) return { error: error.message };

  revalidatePath("/admin");
  revalidatePath("/admin/batches");
  if (batchId !== "all") revalidatePath(`/admin/batches/${batchId}`);
  const label = status === "scheduled" ? "restored" : status === "holiday" ? "marked as holiday" : "cancelled";
  let notice = "";
  if (status !== "scheduled" && formData.get("notify") && date >= todayIST()) {
    const db = createAdminClient();
    const blocked = await whatsappBlocked(db);
    if (blocked) notice = ` ${blocked}`;
    else {
      const n = await queueClassCancelled(db, batchIds, date, status, note ?? null, staff.id, batchId === "all");
      notice = n ? ` WhatsApp sent to ${n} parent${n === 1 ? "" : "s"} over the next few minutes.` : " Parents had already been told.";
    }
  }
  return { ok: `${formatDate(date)} ${label}${batchId === "all" ? " for all batches" : ""}.${notice}` };
}

/**
 * Sets which teachers teach a batch (replaces the current list). Teachers see and mark only their batches.
 * Errors are rare (bad ids); the page simply reloads with the saved list.
 */
export async function setBatchTeachers(batchId: string, formData: FormData) {
  await requireAdmin();
  const ids = z.array(z.string().uuid()).safeParse(formData.getAll("teacher_id"));
  if (!z.string().uuid().safeParse(batchId).success || !ids.success) return;
  const db = createAdminClient();
  // Teachers and admins can be assigned (an admin who teaches a batch); never kiosk accounts.
  const { data: teachers } = ids.data.length
    ? await db.from("staff").select("id").in("id", ids.data).in("role", ["teacher", "admin", "director", "boss"])
    : { data: [] as { id: string }[] };
  const keep = (teachers ?? []).map((t) => t.id);

  let del = db.from("batch_teachers").delete().eq("batch_id", batchId);
  if (keep.length) del = del.not("staff_id", "in", `(${keep.join(",")})`);
  await del;
  if (keep.length) {
    await db
      .from("batch_teachers")
      .upsert(keep.map((staff_id) => ({ batch_id: batchId, staff_id })), { onConflict: "batch_id,staff_id", ignoreDuplicates: true });
  }
  revalidatePath("/admin/batches");
  revalidatePath(`/admin/batches/${batchId}`);
}

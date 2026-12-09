"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { runTick } from "@/lib/jobs";
import { sendAbsentTemplate } from "@/lib/whatsapp";
import { normalizePhone } from "@/lib/phone";
import type { ActionState } from "@/components/ui";

/** Puts a failed/skipped alert back in the queue; the next run (≤ 5 min, or "Run now") sends it. */
export async function retryAlert(id: string) {
  await requireAdmin();
  await createAdminClient()
    .from("alerts")
    .update({ status: "queued", attempts: 0, error: null, created_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", ["failed", "skipped"]);
  revalidatePath("/admin/alerts");
}

/** Runs the scheduled job immediately (mark absentees, send alerts, clean-up). */
export async function runJobNow(_prev: ActionState): Promise<ActionState> {
  await requireAdmin();
  try {
    const r = await runTick(createAdminClient());
    revalidatePath("/admin/alerts");
    revalidatePath("/admin/today");
    return {
      ok: `Done: ${r.absentMarked} marked absent, ${r.alertsQueued} alerts queued, ${r.sent} sent, ${r.failed} failed, ${r.skipped} skipped, ${r.duesCreated} fee dues created, ${r.feeReminders} fee reminders queued, ${r.selfiesDeleted} old selfies deleted.`,
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Sends the absent template with sample values to any number, to check the WhatsApp setup end to end. */
export async function sendTestMessage(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const to = normalizePhone(String(formData.get("phone") ?? ""));
  if (!to) return { error: "Enter a valid phone number." };
  const db = createAdminClient();
  const { data: s } = await db.from("app_settings").select("institute_name, contact_phone").eq("id", 1).single();
  const res = await sendAbsentTemplate(to, {
    institute: s?.institute_name ?? "Ranjan Tutorials",
    student: "TEST STUDENT",
    batch: "Test batch (4:00 PM)",
    date: new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }),
    contact: s?.contact_phone || "the office",
  });
  return res.ok
    ? { ok: `Sent to ${to}. It should arrive within a minute (message id ${res.messageId.slice(0, 24)}…).` }
    : { error: `WhatsApp refused: ${res.error}` };
}

export async function saveWhatsappSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const enabled = formData.get("whatsapp_enabled") === "on";
  const rawContact = String(formData.get("contact_phone") ?? "").trim();
  const contact = rawContact ? normalizePhone(rawContact) : null;
  if (rawContact && !contact) return { error: "Enter a valid contact number." };
  const { error } = await createAdminClient()
    .from("app_settings")
    .update({ whatsapp_enabled: enabled, contact_phone: contact })
    .eq("id", 1);
  if (error) return { error: error.message };
  revalidatePath("/admin/alerts");
  return { ok: enabled ? "Saved. Absent alerts are ON." : "Saved. Absent alerts are OFF (absences are still recorded)." };
}

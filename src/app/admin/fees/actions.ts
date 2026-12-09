"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayIST } from "@/lib/time";
import { whatsappBlocked, sendNowFor } from "@/lib/notifications";
import { balanceOf, DUE_SELECT, queueFeeReminders, refreshPaid, repriceDues, rupees, syncDues, type Due } from "@/lib/fees";
import type { ActionState } from "@/components/ui";

const money = z.preprocess((v) => (typeof v === "string" ? v.replace(/[₹,\s]/g, "") : v), z.coerce.number().min(0, "Amount can't be negative").max(10_000_000));
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");

function refresh(studentId?: string) {
  revalidatePath("/admin/fees");
  revalidatePath("/admin/fees/plans");
  if (studentId) revalidatePath(`/admin/fees/students/${studentId}`);
}

// ---------- Fee plans ----------

const InstallmentSchema = z.object({
  id: z.string().uuid().optional().or(z.literal("")),
  label: z.string().trim().min(1, "Give every installment a name").max(60),
  amount: money,
  due_date: isoDate,
});

/** Saves a batch's fee plan, creates any dues now due, and updates unpaid dues from today on to the new fee. */
export async function saveFeePlan(batchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const db = createAdminClient();
  const today = todayIST();
  const mode = formData.get("mode") === "installments" ? "installments" : "monthly";

  if (mode === "monthly") {
    const parsed = z
      .object({
        monthly_amount: money,
        due_day: z.coerce.number().int().min(1, "Due day must be 1–28").max(28, "Due day must be 1–28 (so it exists in every month)"),
        start_month: z.string().regex(/^\d{4}-\d{2}$/, "Pick the first month to charge"),
      })
      .safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { monthly_amount, due_day, start_month } = parsed.data;
    const { error } = await db.from("fee_plans").upsert({
      batch_id: batchId,
      mode,
      monthly_amount,
      due_day,
      start_month: `${start_month}-01`,
      updated_at: new Date().toISOString(),
    });
    if (error) return { error: error.message };
    // Switched from installments: drop the installments and the ones nothing was paid on.
    await db.from("fee_installments").delete().eq("batch_id", batchId);
    await db.from("fee_dues").delete().eq("batch_id", batchId).like("period_key", "i:%").eq("paid_amount", 0);
    // Months before a (moved) start month that nothing was paid on.
    await db.from("fee_dues").delete().eq("batch_id", batchId).like("period_key", "m:%").eq("paid_amount", 0).lt("due_date", `${start_month}-01`);
  } else {
    let items: z.infer<typeof InstallmentSchema>[];
    try {
      const parsed = z.array(InstallmentSchema).min(1, "Add at least one installment").max(24).safeParse(JSON.parse(String(formData.get("installments") ?? "[]")));
      if (!parsed.success) return { error: parsed.error.issues[0].message };
      items = parsed.data;
    } catch {
      return { error: "Couldn't read the installments." };
    }
    const { error } = await db.from("fee_plans").upsert({
      batch_id: batchId,
      mode,
      monthly_amount: null,
      due_day: null,
      start_month: null,
      updated_at: new Date().toISOString(),
    });
    if (error) return { error: error.message };
    // Switched from monthly: upcoming months nothing was paid on are no longer charged.
    await db.from("fee_dues").delete().eq("batch_id", batchId).like("period_key", "m:%").eq("paid_amount", 0).gte("due_date", today);

    const { data: existing } = await db.from("fee_installments").select("id").eq("batch_id", batchId);
    const keep = new Set(items.map((i) => i.id).filter(Boolean));
    const removed = (existing ?? []).map((e) => e.id).filter((id) => !keep.has(id));
    if (removed.length) {
      await db.from("fee_dues").delete().in("period_key", removed.map((id) => `i:${id}`)).eq("paid_amount", 0);
      await db.from("fee_installments").delete().in("id", removed);
    }
    for (const i of items) {
      const row = { batch_id: batchId, label: i.label, amount: i.amount, due_date: i.due_date };
      const res = i.id ? await db.from("fee_installments").update(row).eq("id", i.id).eq("batch_id", batchId) : await db.from("fee_installments").insert(row);
      if (res.error) return { error: res.error.message };
    }
  }

  try {
    // Installment plans: dues dated in the past keep their amount only if something was paid; changing the plan
    // reprices every unpaid installment. Monthly: only from today on.
    const repriced = await repriceDues(db, batchId, mode === "monthly" ? { fromDate: today } : {});
    const created = await syncDues(db, { batchIds: [batchId] });
    refresh();
    return { ok: `Saved. ${created} new due${created === 1 ? "" : "s"} created${repriced ? `, ${repriced} unpaid due${repriced === 1 ? "" : "s"} updated` : ""}.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Removes a batch's fee plan. Unpaid dues from today on are removed; past dues and payments stay. */
export async function removeFeePlan(batchId: string) {
  await requireAdmin();
  const db = createAdminClient();
  await db.from("fee_dues").delete().eq("batch_id", batchId).eq("paid_amount", 0).gte("due_date", todayIST()).not("period_key", "like", "x:%");
  await db.from("fee_plans").delete().eq("batch_id", batchId);
  refresh();
}

// ---------- Payments ----------

export async function recordPayment(dueId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  const { staff } = await requireAdmin();
  const parsed = z
    .object({
      amount: money.refine((n) => n > 0, "Enter the amount received"),
      paid_on: isoDate,
      method: z.enum(["cash", "upi", "bank", "cheque", "other"]),
      reference: z.string().trim().max(100).optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (parsed.data.paid_on > todayIST()) return { error: "The payment date can't be in the future." };

  const db = createAdminClient();
  const { data: due } = await db.from("fee_dues").select("student_id, amount, paid_amount, waived").eq("id", dueId).single();
  if (!due) return { error: "This due no longer exists." };
  const balance = balanceOf(due);
  if (parsed.data.amount > balance + 0.001) return { error: `Only ${rupees(balance)} is left to pay on this due.` };

  const { error } = await db.from("fee_payments").insert({
    due_id: dueId,
    amount: parsed.data.amount,
    paid_on: parsed.data.paid_on,
    method: parsed.data.method,
    reference: parsed.data.reference || null,
    received_by: staff.id,
  });
  if (error) return { error: error.message };
  await refreshPaid(db, dueId);
  refresh(due.student_id);
  const left = balance - parsed.data.amount;
  return { ok: left > 0 ? `Recorded ${rupees(parsed.data.amount)}. ${rupees(left)} still due.` : `Recorded ${rupees(parsed.data.amount)}. Fully paid ✓` };
}

export async function deletePayment(paymentId: string) {
  await requireAdmin();
  const db = createAdminClient();
  const { data: p } = await db.from("fee_payments").select("due_id, fee_dues(student_id)").eq("id", paymentId).single();
  if (!p) return;
  await db.from("fee_payments").delete().eq("id", paymentId);
  await refreshPaid(db, p.due_id);
  refresh((p.fee_dues as unknown as { student_id: string } | null)?.student_id);
}

// ---------- Dues ----------

export async function setWaived(dueId: string, waived: boolean) {
  await requireAdmin();
  const db = createAdminClient();
  const { data } = await db.from("fee_dues").update({ waived }).eq("id", dueId).select("student_id").single();
  refresh(data?.student_id);
}

/** An extra charge for one student (admission fee, books, a missed month…). */
export async function addCharge(studentId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = z
    .object({
      label: z.string().trim().min(1, "Say what the charge is for").max(80),
      amount: money.refine((n) => n > 0, "Enter the amount"),
      due_date: isoDate,
      batch_id: z.string().uuid().optional().or(z.literal("")),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { error } = await createAdminClient()
    .from("fee_dues")
    .insert({
      student_id: studentId,
      batch_id: parsed.data.batch_id || null,
      period_key: `x:${crypto.randomUUID()}`,
      label: parsed.data.label,
      amount: parsed.data.amount,
      due_date: parsed.data.due_date,
    });
  if (error) return { error: error.message };
  refresh(studentId);
  return { ok: `Added ${parsed.data.label} (${rupees(parsed.data.amount)}).` };
}

/** Deletes a charge added by hand, if nothing has been paid on it. */
export async function deleteCharge(dueId: string) {
  await requireAdmin();
  const db = createAdminClient();
  const { data } = await db.from("fee_dues").delete().eq("id", dueId).like("period_key", "x:%").eq("paid_amount", 0).select("student_id").maybeSingle();
  refresh(data?.student_id);
}

/** A student's custom fee in one batch (empty = back to the batch fee). Updates their unpaid dues in that batch. */
export async function saveOverride(studentId: string, batchId: string, _prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const db = createAdminClient();
  const raw = String(formData.get("amount") ?? "").trim();
  if (raw === "") {
    await db.from("fee_overrides").delete().eq("student_id", studentId).eq("batch_id", batchId);
  } else {
    const parsed = money.safeParse(raw);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const note = String(formData.get("note") ?? "").trim().slice(0, 100) || null;
    const { error } = await db.from("fee_overrides").upsert({ student_id: studentId, batch_id: batchId, amount: parsed.data, note });
    if (error) return { error: error.message };
  }
  try {
    const repriced = await repriceDues(db, batchId, { studentId });
    await syncDues(db, { batchIds: [batchId] });
    refresh(studentId);
    return { ok: raw === "" ? `Back to the batch fee. ${repriced} unpaid due(s) updated.` : `Custom fee saved. ${repriced} unpaid due(s) updated.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ---------- Reminders ----------

/** Sends a WhatsApp fee reminder to the parents of the given dues' students (one message per student). */
export async function sendFeeReminders(dueIds: string[], _prev: ActionState): Promise<ActionState> {
  const { staff } = await requireAdmin();
  const db = createAdminClient();
  const blocked = await whatsappBlocked(db);
  if (blocked) return { error: blocked };
  if (dueIds.length === 0) return { error: "No unpaid fees to remind about." };

  const dues: (Due & { students: { id: string; name: string; parent_phone: string } })[] = [];
  for (let i = 0; i < dueIds.length; i += 200) {
    const { data } = await db.from("fee_dues").select(DUE_SELECT).in("id", dueIds.slice(i, i + 200)).eq("waived", false);
    dues.push(...((data ?? []) as unknown as typeof dues));
  }
  const unpaid = dues.filter((d) => balanceOf(d) > 0);
  const students = new Set(unpaid.map((d) => d.student_id));
  try {
    const queued = await queueFeeReminders(db, unpaid, staff.id);
    if (queued > 0) await sendNowFor(db, [...students]);
    refresh(students.size === 1 ? [...students][0] : undefined);
    revalidatePath("/admin/alerts");
    const already = students.size - queued;
    if (queued === 0) return { error: students.size ? "Already reminded today. A family gets at most one fee reminder a day." : "Nothing is left to pay." };
    return {
      ok: `Fee reminder ${queued === 1 ? "sent" : `queued for ${queued} families`}${already > 0 ? ` (${already} already reminded today)` : ""}. Track delivery on the Alerts page.`,
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function saveFeeSettings(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requireAdmin();
  const parsed = z
    .object({
      fee_remind_days_before: z.coerce.number().int().min(0).max(30, "Days before must be 0–30"),
      fee_remind_overdue_days: z.coerce.number().int().min(0).max(60, "Days after must be 0–60"),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const on = formData.get("fee_auto_reminders") === "on";
  const { error } = await createAdminClient()
    .from("app_settings")
    .update({ fee_auto_reminders: on, ...parsed.data })
    .eq("id", 1);
  if (error) return { error: error.message };
  refresh();
  return { ok: on ? "Saved. Automatic fee reminders are ON." : "Saved. Automatic fee reminders are OFF." };
}

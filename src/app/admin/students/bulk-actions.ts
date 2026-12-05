"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { rollKey } from "@/lib/roll";

/*
 * Batch membership in bulk: from the Students page (tick students → add / remove / move) and from a batch's page
 * (search and add, paste roll numbers, copy another batch, remove). Admins only, like editing a student.
 * Adding to a regular batch also adds the student to their centre's drop-in batches (database trigger, 0014).
 */

export type BulkResult = { ok?: string; error?: string; notFound?: string[] };

const ids = z.array(z.string().uuid()).min(1, "Select at least one student").max(2000);
const id = z.string().uuid("Choose a batch");

function refresh(batchIds: string[]) {
  revalidatePath("/admin/students");
  revalidatePath("/admin/batches");
  revalidatePath("/admin");
  for (const b of batchIds) revalidatePath(`/admin/batches/${b}`);
}

async function batchName(batchId: string) {
  const { data } = await createAdminClient().from("batches").select("name").eq("id", batchId).maybeSingle();
  return data?.name as string | undefined;
}

async function add(studentIds: string[], batchId: string) {
  const db = createAdminClient();
  const { data: already } = await db.from("student_batches").select("student_id").eq("batch_id", batchId).in("student_id", studentIds);
  const have = new Set((already ?? []).map((r) => r.student_id));
  const fresh = studentIds.filter((s) => !have.has(s));
  for (let i = 0; i < fresh.length; i += 500) {
    const { error } = await db
      .from("student_batches")
      .upsert(fresh.slice(i, i + 500).map((student_id) => ({ student_id, batch_id: batchId })), { onConflict: "student_id,batch_id", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  return { added: fresh.length, already: have.size };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Students page: add the selected students to a batch. */
export async function addStudentsToBatch(studentIds: string[], batchId: string): Promise<BulkResult> {
  await requireAdmin();
  const p = z.object({ studentIds: ids, batchId: id }).safeParse({ studentIds, batchId });
  if (!p.success) return { error: p.error.issues[0].message };
  try {
    const { added, already } = await add(p.data.studentIds, p.data.batchId);
    refresh([p.data.batchId]);
    return { ok: `Added ${plural(added, "student")} to ${await batchName(p.data.batchId)}.${already ? ` ${already} were already in it.` : ""}` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Students page and batch page: take the selected students out of a batch. */
export async function removeStudentsFromBatch(studentIds: string[], batchId: string): Promise<BulkResult> {
  await requireAdmin();
  const p = z.object({ studentIds: ids, batchId: id }).safeParse({ studentIds, batchId });
  if (!p.success) return { error: p.error.issues[0].message };
  const { data, error } = await createAdminClient()
    .from("student_batches")
    .delete()
    .eq("batch_id", p.data.batchId)
    .in("student_id", p.data.studentIds)
    .select("student_id");
  if (error) return { error: error.message };
  refresh([p.data.batchId]);
  return { ok: `Removed ${plural(data?.length ?? 0, "student")} from ${await batchName(p.data.batchId)}.` };
}

/** Students page: move the selected students from one batch to another (e.g. XI → XII at the new session). */
export async function moveStudentsToBatch(studentIds: string[], fromBatchId: string, toBatchId: string): Promise<BulkResult> {
  await requireAdmin();
  const p = z.object({ studentIds: ids, from: id, to: id }).safeParse({ studentIds, from: fromBatchId, to: toBatchId });
  if (!p.success) return { error: p.error.issues[0].message };
  if (p.data.from === p.data.to) return { error: "Choose two different batches." };
  const db = createAdminClient();
  const { data: inFrom } = await db.from("student_batches").select("student_id").eq("batch_id", p.data.from).in("student_id", p.data.studentIds);
  const moving = (inFrom ?? []).map((r) => r.student_id as string);
  if (moving.length === 0) return { error: `None of the selected students are in ${await batchName(p.data.from)}.` };
  try {
    await add(moving, p.data.to);
  } catch (e) {
    return { error: (e as Error).message };
  }
  await db.from("student_batches").delete().eq("batch_id", p.data.from).in("student_id", moving);
  refresh([p.data.from, p.data.to]);
  const skipped = p.data.studentIds.length - moving.length;
  return {
    ok: `Moved ${plural(moving.length, "student")} from ${await batchName(p.data.from)} to ${await batchName(p.data.to)}.${
      skipped ? ` ${skipped} weren't in ${await batchName(p.data.from)}, so they were left as they are.` : ""
    }`,
  };
}

/** Students page: mark the selected students active or inactive (inactive = left; kept for old reports). */
export async function setStudentsActive(studentIds: string[], active: boolean): Promise<BulkResult> {
  await requireAdmin();
  const p = ids.safeParse(studentIds);
  if (!p.success) return { error: p.error.issues[0].message };
  const { data, error } = await createAdminClient().from("students").update({ active }).in("id", p.data).select("id");
  if (error) return { error: error.message };
  refresh([]);
  return { ok: `${plural(data?.length ?? 0, "student")} marked ${active ? "active" : "inactive"}.` };
}

/** Batch page: paste roll numbers (one per line, or separated by commas / spaces) and add those students. */
export async function addRollsToBatch(batchId: string, text: string): Promise<BulkResult> {
  await requireAdmin();
  if (!id.safeParse(batchId).success) return { error: "Unknown batch." };
  const typed = [...new Set(text.split(/[\n,;\t]+/).map((s) => s.trim()).filter(Boolean))].slice(0, 2000);
  if (typed.length === 0) return { error: "Paste at least one roll number." };
  const { data } = await createAdminClient().from("students").select("id, roll_no");
  const byKey = new Map<string, string[]>();
  for (const s of data ?? []) byKey.set(rollKey(s.roll_no), [...(byKey.get(rollKey(s.roll_no)) ?? []), s.id]);
  const found: string[] = [];
  const notFound: string[] = [];
  for (const t of typed) {
    const m = byKey.get(rollKey(t)) ?? [];
    if (m.length === 1) found.push(m[0]);
    else notFound.push(t);
  }
  if (found.length === 0) return { error: `No student found for ${typed.length === 1 ? "that roll number" : "those roll numbers"}.`, notFound };
  try {
    const { added, already } = await add([...new Set(found)], batchId);
    refresh([batchId]);
    return {
      ok: `Added ${plural(added, "student")}.${already ? ` ${already} were already in this batch.` : ""}`,
      ...(notFound.length ? { notFound } : {}),
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Batch page: copy every active student of another batch into this one. */
export async function copyBatchStudents(batchId: string, sourceId: string): Promise<BulkResult> {
  await requireAdmin();
  const p = z.object({ batchId: id, sourceId: id }).safeParse({ batchId, sourceId });
  if (!p.success) return { error: p.error.issues[0].message };
  const { data } = await createAdminClient()
    .from("student_batches")
    .select("student_id, students!inner(active)")
    .eq("batch_id", p.data.sourceId)
    .eq("students.active", true);
  const list = (data ?? []).map((r) => r.student_id as string);
  if (list.length === 0) return { error: `${await batchName(p.data.sourceId)} has no active students.` };
  try {
    const { added, already } = await add(list, p.data.batchId);
    refresh([p.data.batchId]);
    return { ok: `Copied ${plural(added, "student")} from ${await batchName(p.data.sourceId)}.${already ? ` ${already} were already here.` : ""}` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

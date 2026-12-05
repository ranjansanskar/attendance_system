"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRows, readTable, toRawRows, type PreviewRow, type RawRow } from "@/lib/student-import";
import { defaultPinFromPhone } from "@/lib/phone";
import { hashPin } from "@/lib/crypto";
import { appOrigin, queueLoginDetails, whatsappBlocked } from "@/lib/notifications";

const MAX_ROWS = 2000;

export type PreviewResult = { rows: PreviewRow[] } | { error: string };

/** Step 1 → 2: read the uploaded file and check every row. Saves nothing. */
export async function previewImportFile(formData: FormData): Promise<PreviewResult> {
  await requireAdmin();
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an Excel (.xlsx) or CSV file first." };
  if (file.size > 5_000_000) return { error: "That file is larger than 5 MB." };
  let table: string[][];
  try {
    table = await readTable(file);
  } catch {
    return { error: "Couldn't read that file. Save it as .xlsx or .csv and try again." };
  }
  const parsed = toRawRows(table);
  if ("error" in parsed) return parsed;
  if (parsed.rows.length === 0) return { error: "The file has no student rows under the header." };
  if (parsed.rows.length > MAX_ROWS) return { error: `That's ${parsed.rows.length} rows. Import at most ${MAX_ROWS} at a time.` };
  const extra = String(formData.get("extra_batch") ?? "") || null;
  const { rows } = await checkRows(createAdminClient(), parsed.rows, extra);
  return { rows };
}

/** Re-check after fixes made in the preview (e.g. a batch name replaced with the suggestion). */
export async function recheckImport(raw: RawRow[], extraBatchId: string | null): Promise<PreviewResult> {
  await requireAdmin();
  if (raw.length > MAX_ROWS) return { error: "Too many rows." };
  const { rows } = await checkRows(createAdminClient(), raw.map(strip), extraBatchId);
  return { rows };
}

export type CommitResult =
  | { added: number; updated: number; unchanged: number; skipped: PreviewRow[]; loginMessages: number; whatsappNote: string | null }
  | { error: string };

/** Step 3: save. Rows are checked again here; rows with problems are skipped and returned. */
export async function commitImport(raw: RawRow[], extraBatchId: string | null): Promise<CommitResult> {
  const { staff } = await requireAdmin();
  if (raw.length > MAX_ROWS) return { error: "Too many rows." };
  const db = createAdminClient();
  const { rows, existing, batchIdByName } = await checkRows(db, raw.map(strip), extraBatchId);

  const idsFor = (r: PreviewRow) => [...new Set([...r.batches.map((n) => batchIdByName.get(n)).filter((x): x is string => !!x), ...(extraBatchId ? [extraBatchId] : [])])];
  const memberships: { student_id: string; batch_id: string }[] = [];
  let added = 0;
  let updated = 0;
  const newIds: string[] = [];

  // New students, with the default PIN (first 6 digits of the parent's phone).
  const fresh = rows.filter((r) => r.status === "new");
  for (let i = 0; i < fresh.length; i += 100) {
    const part = fresh.slice(i, i + 100);
    const records = await Promise.all(
      part.map(async (r) => {
        const pin = defaultPinFromPhone(r.parent_phone);
        return {
          roll_no: r.roll_no,
          name: r.name,
          parent_phone: r.parent_phone,
          parent_name: r.parent_name || null,
          student_phone: r.student_phone || null,
          checkin_method: r.checkin_method || "phone",
          ...(pin ? { pin_hash: await hashPin(pin), pin_set_at: new Date().toISOString() } : {}),
        };
      }),
    );
    const { data, error } = await db.from("students").insert(records).select("id, roll_no");
    if (error) return { error: `Stopped after ${added} new students: ${error.message}` };
    const idByRoll = new Map((data ?? []).map((s) => [s.roll_no, s.id as string]));
    for (const r of part) {
      const id = idByRoll.get(r.roll_no);
      if (!id) continue;
      added++;
      newIds.push(id);
      for (const b of idsFor(r)) memberships.push({ student_id: id, batch_id: b });
    }
  }

  // Existing students: only the filled-in cells change; blank cells keep what's saved. Batches are only added.
  for (const r of rows.filter((x) => x.status === "update")) {
    const ex = existing.get(r.roll_no);
    if (!ex) continue;
    const patch: Record<string, string> = {};
    if (r.name && r.name.toLowerCase() !== ex.name.toLowerCase()) patch.name = r.name;
    if (r.parent_phone && r.parent_phone !== ex.parent_phone) patch.parent_phone = r.parent_phone;
    if (r.parent_name && r.parent_name.toLowerCase() !== (ex.parent_name ?? "").toLowerCase()) patch.parent_name = r.parent_name;
    if (r.student_phone && r.student_phone !== ex.student_phone) patch.student_phone = r.student_phone;
    if (r.checkin_method && r.checkin_method !== ex.checkin_method) patch.checkin_method = r.checkin_method;
    if (Object.keys(patch).length) {
      const { error } = await db.from("students").update(patch).eq("id", ex.id);
      if (error) {
        r.status = "error";
        r.issues.push({ field: "roll_no", message: `Not saved: ${error.message}` });
        continue;
      }
    }
    updated++;
    for (const b of idsFor(r)) memberships.push({ student_id: ex.id, batch_id: b });
  }

  for (let i = 0; i < memberships.length; i += 500) {
    await db.from("student_batches").upsert(memberships.slice(i, i + 500), { onConflict: "student_id,batch_id", ignoreDuplicates: true });
  }

  // WhatsApp login details to the new students (sent over the next few minutes).
  let loginMessages = 0;
  const blocked = newIds.length ? await whatsappBlocked(db) : null;
  if (newIds.length && !blocked) {
    const { data } = await db.from("students").select("id, name, roll_no, parent_phone, student_phone, pin_set_at").in("id", newIds);
    const list = (data ?? []).flatMap((st) => {
      const pin = defaultPinFromPhone(st.parent_phone);
      return pin ? [{ ...st, pin }] : [];
    });
    loginMessages = (await queueLoginDetails(db, list, { createdBy: staff.id, origin: await appOrigin() })).messages;
  }

  revalidatePath("/admin/students");
  revalidatePath("/admin/batches");
  revalidatePath("/admin");
  return {
    added,
    updated,
    unchanged: rows.filter((r) => r.status === "same").length,
    skipped: rows.filter((r) => r.status === "error"),
    loginMessages,
    whatsappNote: newIds.length && blocked ? blocked.replace("no message was sent", "login details weren't sent") : null,
  };
}

/** Only the fields a row is made of (the browser sends back preview rows). */
function strip(r: RawRow): RawRow {
  const s = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "");
  return {
    line: Number(r.line) || 0,
    roll_no: s(r.roll_no).trim(),
    name: s(r.name).trim(),
    parent_phone: s(r.parent_phone).trim(),
    parent_name: s(r.parent_name).trim(),
    student_phone: s(r.student_phone).trim(),
    checkin_method: s(r.checkin_method).trim(),
    batches: Array.isArray(r.batches) ? r.batches.map(s).filter(Boolean).slice(0, 20) : [],
  };
}

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import { parseCsv } from "@/lib/csv";
import { normalizePhone } from "@/lib/phone";
import { rollKey } from "@/lib/roll";

/*
 * Bulk import, step by step: read the file → check every row against the database (preview) → save.
 * The preview never writes anything. Saving checks the rows again, so the browser can't sneak in bad data.
 */

export type RawRow = {
  line: number;
  roll_no: string;
  name: string;
  parent_phone: string;
  parent_name: string;
  student_phone: string;
  checkin_method: string;
  batches: string[];
};

export type Issue = {
  field: "roll_no" | "name" | "parent_phone" | "student_phone" | "checkin_method" | "batches";
  message: string;
  /** For an unknown batch name: the closest real batch, to fix with one click. */
  suggestion?: { from: string; to: string };
};

export type PreviewRow = RawRow & {
  status: "new" | "update" | "same" | "error";
  issues: Issue[];
  /** For updates: what will change, e.g. "Parent phone +91 98… → +91 99…". */
  changes: string[];
  /** Batches the student will be added to (names), for new and existing students. */
  addBatches: string[];
  existingRoll?: string;
};

// Column headers people actually write → our field names.
const ALIASES: Record<string, keyof Omit<RawRow, "line" | "batches"> | "batches" | "batch"> = {
  roll_no: "roll_no", rollno: "roll_no", roll: "roll_no", roll_number: "roll_no", enrollment: "roll_no", enrollment_no: "roll_no",
  enrolment_no: "roll_no", enrollment_number: "roll_no", admission_no: "roll_no",
  name: "name", student_name: "name", students_name: "name", student: "name", full_name: "name",
  parent_phone: "parent_phone", parent_mobile: "parent_phone", parent_whatsapp: "parent_phone", parents_phone: "parent_phone",
  father_phone: "parent_phone", father_mobile: "parent_phone", mobile: "parent_phone", phone: "parent_phone", whatsapp: "parent_phone",
  father_no: "parent_phone", father_number: "parent_phone", parent_no: "parent_phone", parent_number: "parent_phone", mobile_no: "parent_phone",
  phone_no: "parent_phone", contact_no: "parent_phone", contact: "parent_phone",
  parent_name: "parent_name", father_name: "parent_name", guardian_name: "parent_name", parents_name: "parent_name",
  student_phone: "student_phone", student_mobile: "student_phone", student_whatsapp: "student_phone", students_no: "student_phone",
  students_phone: "student_phone", students_mobile: "student_phone",
  checkin_method: "checkin_method", check_in: "checkin_method", checkin: "checkin_method", check_in_method: "checkin_method",
  check_in_phone_kiosk: "checkin_method", check_in_phonekiosk: "checkin_method",
  batches: "batches", batch: "batch",
};

const headerKey = (h: string) => h.toLowerCase().replace(/\(.*?\)/g, (m) => m.replace(/[()]/g, "")).replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

function fieldFor(header: string): string | null {
  const k = headerKey(header);
  if (/^batch_?\d+$/.test(k)) return "batch";
  return ALIASES[k] ?? null;
}

/** Reads the first sheet ("Students" if there is one) of an .xlsx, or a CSV, into rows of text. */
export async function readTable(file: File): Promise<string[][]> {
  const buf = Buffer.from(await file.arrayBuffer());
  const isXlsx = /\.xlsx$/i.test(file.name) || buf.subarray(0, 2).toString() === "PK";
  if (!isXlsx) return parseCsv(buf.toString("utf8").replace(/^﻿/, ""));
  const wb = new ExcelJS.Workbook();
  // exceljs's Buffer type predates Node's generic Buffer.
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const ws = wb.getWorksheet("Students") ?? wb.worksheets[0];
  if (!ws) return [];
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    for (let c = 1; c <= ws.columnCount; c++) cells.push(cellText(row.getCell(c)));
    rows.push(cells);
  });
  return rows;
}

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  if (typeof v === "object" && "result" in v) return String(v.result ?? "");
  if (typeof v === "object" && "richText" in v) return v.richText.map((t) => t.text).join("");
  if (typeof v === "object" && "text" in v) return String(v.text);
  return String(cell.text ?? v).trim();
}

/** Table of text → raw rows. Returns an error if the required columns are missing. */
export function toRawRows(table: string[][]): { rows: RawRow[] } | { error: string } {
  const headerAt = table.findIndex((r) => r.some((c) => fieldFor(c) === "roll_no"));
  if (headerAt === -1) return { error: "Couldn't find the header row. The first row should have columns like Roll no, Name, Parent phone." };
  const fields = table[headerAt].map(fieldFor);
  for (const [f, label] of [["roll_no", "Roll no"], ["name", "Name"], ["parent_phone", "Parent phone"]] as const) {
    if (!fields.includes(f)) return { error: `Missing the "${label}" column.` };
  }
  const rows: RawRow[] = [];
  table.slice(headerAt + 1).forEach((cells, i) => {
    const r: RawRow = { line: headerAt + i + 2, roll_no: "", name: "", parent_phone: "", parent_name: "", student_phone: "", checkin_method: "", batches: [] };
    fields.forEach((f, c) => {
      const v = (cells[c] ?? "").trim();
      if (!f || !v) return;
      if (f === "batch" || f === "batches") r.batches.push(...v.split(/[;|\n]/).map((s) => s.trim()).filter(Boolean));
      else (r as unknown as Record<string, string>)[f] = v;
    });
    if (!r.roll_no && !r.name && !r.parent_phone) return; // empty line
    if (/^demo/i.test(r.roll_no)) return; // example rows from the template
    rows.push(r);
  });
  return { rows };
}

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Similarity 0–1 of two names (Dice coefficient on letter pairs): "XII Acc B1 I" ~ "XII Accounts B1 (I)". */
function similarity(a: string, b: string): number {
  const x = clean(a);
  const y = clean(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const pairs = (s: string) => {
    const m = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) m.set(s.slice(i, i + 2), (m.get(s.slice(i, i + 2)) ?? 0) + 1);
    return m;
  };
  const px = pairs(x);
  const py = pairs(y);
  let both = 0;
  for (const [k, n] of px) both += Math.min(n, py.get(k) ?? 0);
  return (2 * both) / (x.length - 1 + y.length - 1);
}

type DbStudent = {
  id: string;
  roll_no: string;
  name: string;
  parent_phone: string;
  parent_name: string | null;
  student_phone: string | null;
  checkin_method: string;
  student_batches: { batch_id: string }[];
};

export type Checked = {
  rows: PreviewRow[];
  batches: { id: string; name: string }[];
  /** roll (as in the file) → existing student, for saving. */
  existing: Map<string, DbStudent>;
  batchIdByName: Map<string, string>;
};

/** Checks every row against the database. Writes nothing. */
export async function checkRows(db: SupabaseClient, raw: RawRow[], extraBatchId: string | null = null): Promise<Checked> {
  const [{ data: batchRows }, { data: studentRows }] = await Promise.all([
    db.from("batches").select("id, name, active").order("name"),
    db.from("students").select("id, roll_no, name, parent_phone, parent_name, student_phone, checkin_method, student_batches(batch_id)"),
  ]);
  const batches = (batchRows ?? []).filter((b) => b.active) as { id: string; name: string }[];
  const allBatches = (batchRows ?? []) as { id: string; name: string }[];
  const byClean = new Map(allBatches.map((b) => [clean(b.name), b]));
  const nameOf = new Map(allBatches.map((b) => [b.id, b.name]));
  const byKey = new Map<string, DbStudent[]>();
  for (const s of (studentRows ?? []) as DbStudent[]) byKey.set(rollKey(s.roll_no), [...(byKey.get(rollKey(s.roll_no)) ?? []), s]);

  const extraName = extraBatchId ? nameOf.get(extraBatchId) : undefined;
  const existing = new Map<string, DbStudent>();
  const batchIdByName = new Map<string, string>();
  const seen = new Map<string, number>();

  const rows = raw.map((r): PreviewRow => {
    const issues: Issue[] = [];
    if (!r.roll_no) issues.push({ field: "roll_no", message: "Roll number is missing" });
    if (!r.name) issues.push({ field: "name", message: "Name is missing" });

    const key = rollKey(r.roll_no);
    if (key && seen.has(key)) issues.push({ field: "roll_no", message: `Same roll number as line ${seen.get(key)}` });
    else if (key) seen.set(key, r.line);

    const parent = normalizePhone(r.parent_phone);
    if (!r.parent_phone) issues.push({ field: "parent_phone", message: "Parent phone is missing" });
    else if (!parent) issues.push({ field: "parent_phone", message: `"${r.parent_phone}" isn't a valid mobile number (needs 10 digits)` });
    const studentPhone = r.student_phone ? normalizePhone(r.student_phone) : null;
    if (r.student_phone && !studentPhone) issues.push({ field: "student_phone", message: `"${r.student_phone}" isn't a valid mobile number` });

    const method = (r.checkin_method || "phone").toLowerCase();
    if (method !== "phone" && method !== "kiosk") issues.push({ field: "checkin_method", message: `Check-in must be "phone" or "kiosk", not "${r.checkin_method}"` });

    const ids: string[] = [];
    for (const name of r.batches) {
      const hit = byClean.get(clean(name));
      if (hit) {
        ids.push(hit.id);
        batchIdByName.set(name, hit.id);
        continue;
      }
      const best = batches.map((b) => ({ b, s: similarity(name, b.name) })).sort((a, b) => b.s - a.s)[0];
      issues.push({
        field: "batches",
        message: `No batch called "${name}"`,
        ...(best && best.s >= 0.45 ? { suggestion: { from: name, to: best.b.name } } : {}),
      });
    }
    if (extraBatchId) ids.push(extraBatchId);

    // Existing student: same roll number, ignoring dots, spaces and capitals. Two possible matches = a problem.
    const matches = key ? (byKey.get(key) ?? []) : [];
    if (matches.length > 1) issues.push({ field: "roll_no", message: `Matches ${matches.length} students (${matches.map((m) => m.roll_no).join(", ")})` });
    const ex = matches.length === 1 ? matches[0] : undefined;
    if (ex) existing.set(r.roll_no, ex);

    const has = new Set(ex?.student_batches.map((b) => b.batch_id) ?? []);
    const addBatches = [...new Set(ids)].filter((id) => !has.has(id)).map((id) => nameOf.get(id) ?? (id === extraBatchId ? (extraName ?? "") : ""));

    const changes: string[] = [];
    if (ex) {
      if (r.name && r.name.toLowerCase() !== ex.name.toLowerCase()) changes.push(`Name: ${ex.name} → ${r.name}`);
      if (parent && parent !== ex.parent_phone) changes.push(`Parent phone: ${ex.parent_phone} → ${parent}`);
      if (r.parent_name && r.parent_name.toLowerCase() !== (ex.parent_name ?? "").toLowerCase()) changes.push(`Parent name: ${ex.parent_name || "—"} → ${r.parent_name}`);
      if (studentPhone && studentPhone !== ex.student_phone) changes.push(`Student phone: ${ex.student_phone || "—"} → ${studentPhone}`);
      if (r.checkin_method && method !== ex.checkin_method) changes.push(`Check-in: ${ex.checkin_method} → ${method}`);
    }

    const status: PreviewRow["status"] = issues.length ? "error" : !ex ? "new" : changes.length || addBatches.length ? "update" : "same";
    return {
      ...r,
      parent_phone: parent ?? r.parent_phone,
      student_phone: studentPhone ?? r.student_phone,
      checkin_method: r.checkin_method ? method : "",
      status,
      issues,
      changes,
      addBatches,
      existingRoll: ex && ex.roll_no !== r.roll_no ? ex.roll_no : undefined,
    };
  });
  return { rows, batches, existing, batchIdByName };
}

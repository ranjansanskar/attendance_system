import ExcelJS from "exceljs";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The bulk-import template: a "Students" sheet whose batch columns are dropdowns of the real batch names
 * (so nobody types them wrong), a "Batches" list, and "How to fill" notes.
 */
export async function GET() {
  await requireAdmin();
  const db = createAdminClient();
  const { data: rows } = await db.from("batches").select("name, centres(name)").eq("active", true).order("name");
  const batches = (rows ?? []) as unknown as { name: string; centres: { name: string } | null }[];

  const wb = new ExcelJS.Workbook();
  wb.creator = "Ranjan Tutorials Attendance";
  const ws = wb.addWorksheet("Students", { views: [{ state: "frozen", ySplit: 1 }] });
  const cols = [
    { header: "Roll no", key: "roll_no", width: 18 },
    { header: "Name", key: "name", width: 26 },
    { header: "Parent phone", key: "parent_phone", width: 16 },
    { header: "Parent name", key: "parent_name", width: 22 },
    { header: "Student phone", key: "student_phone", width: 16 },
    { header: "Batch 1", key: "batch_1", width: 28 },
    { header: "Batch 2", key: "batch_2", width: 28 },
    { header: "Batch 3", key: "batch_3", width: 28 },
    { header: "Check-in (phone/kiosk)", key: "checkin_method", width: 22 },
  ];
  ws.columns = cols;
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.height = 22;
  head.eachCell((c, n) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: n <= 3 ? "FF0F2A5C" : "FF1E4BA8" } };
    c.alignment = { vertical: "middle" };
  });

  const list = wb.addWorksheet("Batches");
  list.columns = [
    { header: "Batch", key: "name", width: 32 },
    { header: "Centre", key: "centre", width: 16 },
  ];
  list.getRow(1).font = { bold: true };
  for (const b of batches) list.addRow({ name: b.name, centre: b.centres?.name ?? "" });

  const LAST = 1000;
  const range = `Batches!$A$2:$A$${Math.max(2, batches.length + 1)}`;
  for (let r = 2; r <= LAST; r++) {
    for (const c of ["C", "E"]) ws.getCell(`${c}${r}`).numFmt = "@"; // phone numbers stay as typed
    for (const c of ["F", "G", "H"]) {
      ws.getCell(`${c}${r}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [range],
        showErrorMessage: true,
        errorTitle: "Unknown batch",
        error: "Pick a batch from the list (see the Batches sheet).",
      };
    }
    ws.getCell(`I${r}`).dataValidation = { type: "list", allowBlank: true, formulae: ['"phone,kiosk"'] };
  }

  const help = wb.addWorksheet("How to fill");
  help.getColumn(1).width = 110;
  [
    "How to fill the Students sheet",
    "",
    "• One student per row. Roll no, Name and Parent phone are required; everything else is optional.",
    "• Parent phone: the WhatsApp number for absent alerts, 10 digits (e.g. 9876543210). +91 is added for you.",
    "• Batch 1–3: pick from the dropdown. Leave empty if not decided yet. A student in more batches: add the rest in the app.",
    "• Check-in: phone (default) or kiosk for students without a smartphone.",
    "• A roll number that is already in the app updates that student: only filled-in cells change, blank cells keep",
    "  what is saved, and batches are added (never removed).",
    "• New students get the default PIN: the first 6 digits of the parent's phone.",
    "",
    "Then in the app: Students → Import from Excel → upload this file. You'll see every row checked before anything is saved.",
  ].forEach((t, i) => {
    const row = help.addRow([t]);
    if (i === 0) row.font = { bold: true, size: 14 };
  });

  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="student-import-template.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}

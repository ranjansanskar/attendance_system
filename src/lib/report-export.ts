import "server-only";
import { formatPhone } from "@/lib/phone";
import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTableImport from "jspdf-autotable";

// The package is CommonJS: bundlers hand us the function, plain Node hands us { default: fn }.
const autoTable: typeof autoTableImport =
  (autoTableImport as unknown as { default?: typeof autoTableImport }).default ?? autoTableImport;
import type { Mark, Report } from "@/lib/reports";

export type ExportMeta = { institute: string; batchLabel: string; minPct: number };

const LETTER: Record<Mark, string> = { present: "P", late: "L", absent: "A", unmarked: "-" };
const STATUS_WORD = { present: "Present", late: "Late", absent: "Absent" } as const;
const shortDate = (d: string) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const pctText = (p: number | null) => (p === null ? "-" : `${p}%`);

function sheetName(name: string, used: Set<string>) {
  const base = name.replace(/[[\]:*?/\\]/g, " ").slice(0, 28).trim() || "Batch";
  let n = base;
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base.slice(0, 26)} ${i}`;
  used.add(n.toLowerCase());
  return n;
}

const RED = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDE2E2" } } as const;
const AMBER = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } } as const;
const HEAD = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } } as const;

/** Excel workbook: Summary, By batch, and one register sheet per batch (students × dates). */
export async function reportToXlsx(r: Report, meta: ExportMeta): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = meta.institute;
  const used = new Set<string>(["summary", "by batch"]);

  // ---- Summary ----
  const s = wb.addWorksheet("Summary", { views: [{ state: "frozen", ySplit: 6 }] });
  s.addRow([`${meta.institute}: attendance report`]).font = { bold: true, size: 14 };
  s.addRow([`Period: ${shortDate(r.from)} – ${shortDate(r.to)}   ·   Batches: ${meta.batchLabel}`]);
  s.addRow([
    `Overall: ${pctText(r.totals.pct)}   ·   Present ${r.totals.present}   ·   Late ${r.totals.late}   ·   Absent ${r.totals.absent}   ·   Not marked ${r.totals.unmarked}`,
  ]);
  s.addRow([`Rows highlighted red are below ${meta.minPct}%. Attendance % = (present + late) ÷ classes held.`]).font = {
    italic: true,
    color: { argb: "FF6B7280" },
  };
  s.addRow([]);
  const header = s.addRow(["Roll no", "Name", "Parent phone", "Batches", "Classes held", "Present", "Late", "Absent", "Not marked", "Attendance %", "Additional classes"]);
  header.font = { bold: true };
  header.eachCell((c) => (c.fill = HEAD));
  for (const st of [...r.students].sort((a, b) => a.roll_no.localeCompare(b.roll_no, undefined, { numeric: true }))) {
    const row = s.addRow([
      st.roll_no,
      st.name,
      formatPhone(st.parent_phone),
      st.batches.join(", "),
      st.held,
      st.present,
      st.late,
      st.absent,
      st.unmarked,
      st.pct === null ? null : st.pct / 100,
      st.extra,
    ]);
    row.getCell(10).numFmt = "0.0%";
    if (st.pct !== null && st.pct < meta.minPct) row.eachCell((c) => (c.fill = RED));
  }
  s.columns.forEach((c, i) => (c.width = [16, 26, 17, 34, 13, 9, 7, 9, 11, 13, 18][i]));
  s.autoFilter = { from: { row: 6, column: 1 }, to: { row: 6, column: 9 } };

  // ---- By batch ----
  const b = wb.addWorksheet("By batch");
  const bh = b.addRow(["Batch", "Timings", "Classes held", "Attendance %"]);
  bh.font = { bold: true };
  bh.eachCell((c) => (c.fill = HEAD));
  for (const x of r.batches) {
    const row = b.addRow([x.name, x.timings, x.held, x.pct === null ? null : x.pct / 100]);
    row.getCell(4).numFmt = "0.0%";
  }
  b.columns.forEach((c, i) => (c.width = [30, 44, 13, 13][i]));

  // ---- Reasons: every record with a reason a teacher recorded (any status) ----
  const rs = wb.addWorksheet(sheetName("Reasons", used), { views: [{ state: "frozen", ySplit: 2 }] });
  rs.addRow([r.reasons.length ? "Reasons recorded by teachers, newest first" : "No reasons recorded in this period"]).font = { bold: true };
  const rh = rs.addRow(["Date", "Roll no", "Name", "Parent phone", "Batch", "Status", "Reason", "Marked by"]);
  rh.font = { bold: true };
  rh.eachCell((c) => (c.fill = HEAD));
  for (const x of r.reasons) {
    const row = rs.addRow([shortDate(x.date), x.roll_no, x.name, formatPhone(x.parent_phone), x.batch, STATUS_WORD[x.status], x.reason, x.by ?? ""]);
    row.getCell(7).alignment = { wrapText: true, vertical: "top" };
    if (x.status === "absent") row.getCell(6).fill = RED;
    else if (x.status === "late") row.getCell(6).fill = AMBER;
  }
  rs.columns.forEach((c, i) => (c.width = [10, 16, 26, 17, 26, 10, 50, 18][i]));

  // ---- Registers ----
  for (const reg of r.registers) {
    const w = wb.addWorksheet(sheetName(reg.batch.name, used), { views: [{ state: "frozen", xSplit: 2, ySplit: 2 }] });
    w.addRow([`${reg.batch.name} (${reg.batch.timings}): P = present, L = late, A = absent, - = not marked. A red corner = reason recorded (hover)`]).font = {
      bold: true,
    };
    const h = w.addRow(["Roll no", "Name", ...reg.dates.map(shortDate), "Attendance %"]);
    h.font = { bold: true };
    h.eachCell((c) => (c.fill = HEAD));
    for (const row of reg.rows) {
      const xr = w.addRow([row.roll_no, row.name, ...reg.dates.map((d) => LETTER[row.cells[d]]), row.pct === null ? null : row.pct / 100]);
      xr.getCell(reg.dates.length + 3).numFmt = "0.0%";
      reg.dates.forEach((d, i) => {
        const cell = xr.getCell(i + 3);
        cell.alignment = { horizontal: "center" };
        if (row.cells[d] === "absent" || row.cells[d] === "unmarked") cell.fill = RED;
        else if (row.cells[d] === "late") cell.fill = AMBER;
        if (row.notes[d]) cell.note = row.notes[d]; // hover to see the reason
      });
    }
    w.getColumn(1).width = 16;
    w.getColumn(2).width = 26;
    for (let i = 0; i < reg.dates.length; i++) w.getColumn(i + 3).width = 7;
    w.getColumn(reg.dates.length + 3).width = 13;
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Printable PDF: summary + student table (A4 portrait), then one landscape register page per batch. */
export function reportToPdf(r: Report, meta: ExportMeta): Buffer {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const ascii = (t: string) => t.replace(/[–—]/g, "-").replace(/·/g, "|").replace(/[^\x20-\x7E]/g, "");

  doc.setFontSize(15);
  doc.text(ascii(`${meta.institute}: attendance report`), 40, 48);
  doc.setFontSize(10);
  doc.text(ascii(`Period: ${shortDate(r.from)} - ${shortDate(r.to)}    Batches: ${meta.batchLabel}`), 40, 66);
  doc.text(
    `Overall: ${pctText(r.totals.pct)}    Present ${r.totals.present}    Late ${r.totals.late}    Absent ${r.totals.absent}    Not marked ${r.totals.unmarked}`,
    40,
    82,
  );
  doc.setTextColor(110);
  doc.text(`Red = below ${meta.minPct}%. Attendance % = (present + late) / classes held.`, 40, 98);
  doc.setTextColor(0);

  const students = [...r.students].sort((a, b) => a.roll_no.localeCompare(b.roll_no, undefined, { numeric: true }));
  autoTable(doc, {
    startY: 110,
    head: [["Roll no", "Name", "Parent phone", "Batches", "Held", "P", "L", "A", "N/M", "%", "Addl. classes"]],
    body: students.map((s) => [
      ascii(s.roll_no),
      ascii(s.name),
      formatPhone(s.parent_phone),
      ascii(s.batches.join(", ")),
      s.held,
      s.present,
      s.late,
      s.absent,
      s.unmarked,
      pctText(s.pct),
      s.extra,
    ]),
    styles: { fontSize: 8, cellPadding: 3 },
    headStyles: { fillColor: [37, 99, 235] },
    columnStyles: { 2: { cellWidth: 72 }, 3: { cellWidth: 100 }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" }, 7: { halign: "right" }, 8: { halign: "right" }, 9: { halign: "right", fontStyle: "bold" }, 10: { halign: "right" } },
    didParseCell: (d) => {
      if (d.section === "head" && d.column.index >= 4) d.cell.styles.halign = "right";
      if (d.section !== "body") return;
      const s = students[d.row.index];
      if (s.pct !== null && s.pct < meta.minPct) d.cell.styles.textColor = [200, 30, 30];
    },
  });

  for (const reg of r.registers) {
    if (reg.dates.length === 0) continue;
    doc.addPage("a4", "landscape");
    doc.setFontSize(12);
    doc.text(ascii(`${reg.batch.name}: register`), 30, 36);
    doc.setFontSize(8);
    doc.text(ascii(reg.batch.timings), 30, 48);
    doc.text("P = present, L = late, A = absent, - = not marked", 30, 58);
    autoTable(doc, {
      startY: 66,
      margin: { left: 30, right: 30 },
      head: [["Name", ...reg.dates.map((d) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`), "%"]],
      body: reg.rows.map((row) => [ascii(row.name), ...reg.dates.map((d) => LETTER[row.cells[d]]), pctText(row.pct)]),
      styles: { fontSize: reg.dates.length > 20 ? 6 : 8, cellPadding: 2, halign: "center" },
      columnStyles: { 0: { halign: "left", cellWidth: 110 } },
      headStyles: { fillColor: [37, 99, 235] },
      didParseCell: (d) => {
        if (d.section === "head" && d.column.index === 0) d.cell.styles.halign = "left";
        if (d.section === "body" && d.column.index === reg.dates.length + 1) {
          const p = reg.rows[d.row.index].pct;
          d.cell.styles.fontStyle = "bold";
          if (p !== null && p < meta.minPct) d.cell.styles.textColor = [200, 30, 30];
          return;
        }
        if (d.section !== "body" || d.column.index === 0) return;
        if (d.cell.raw === "A" || d.cell.raw === "-") d.cell.styles.textColor = [200, 30, 30];
        if (d.cell.raw === "L") d.cell.styles.textColor = [180, 110, 0];
      },
    });
  }

  if (r.reasons.length) {
    doc.addPage("a4", "portrait");
    doc.setFontSize(12);
    doc.text("Reasons recorded by teachers", 40, 40);
    autoTable(doc, {
      startY: 52,
      head: [["Date", "Roll no", "Name", "Batch", "Status", "Reason", "Marked by"]],
      body: r.reasons.map((x) => [
        shortDate(x.date),
        ascii(x.roll_no),
        ascii(x.name),
        ascii(x.batch),
        STATUS_WORD[x.status],
        ascii(x.reason),
        ascii(x.by ?? ""),
      ]),
      styles: { fontSize: 8, cellPadding: 3, valign: "top" },
      headStyles: { fillColor: [37, 99, 235] },
      columnStyles: { 0: { cellWidth: 42 }, 4: { cellWidth: 44 }, 5: { cellWidth: 150 } },
      didParseCell: (d) => {
        if (d.section !== "body" || d.column.index !== 4) return;
        if (d.cell.raw === "Absent") d.cell.styles.textColor = [200, 30, 30];
        if (d.cell.raw === "Late") d.cell.styles.textColor = [180, 110, 0];
      },
    });
  }

  return Buffer.from(doc.output("arraybuffer"));
}

/** One-page report for a parent: one student, one period. `logo` is the institute logo (JPEG), if available. */
export function studentReportPdf(
  c: import("@/lib/report-insights").StudentCard,
  meta: { institute: string; period: string; contact: string | null; logo: Uint8Array | null },
): Buffer {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const ascii = (t: string) => t.replace(/[–—]/g, "-").replace(/·/g, "|").replace(/[^\x20-\x7E]/g, "");
  const W = doc.internal.pageSize.getWidth();
  let y = 40;
  if (meta.logo) {
    doc.addImage(meta.logo, "JPEG", 40, y, 243 * 0.75, 76 * 0.75);
    y += 76 * 0.75 + 18;
  } else {
    doc.setFontSize(16);
    doc.text(ascii(meta.institute), 40, y + 16);
    y += 34;
  }
  doc.setDrawColor(15, 42, 92);
  doc.setLineWidth(1.5);
  doc.line(40, y, W - 40, y);
  y += 26;
  doc.setFontSize(18);
  doc.setTextColor(15, 42, 92);
  doc.text("Attendance report", 40, y);
  doc.setFontSize(11);
  doc.setTextColor(90);
  doc.text(ascii(meta.period), W - 40, y, { align: "right" });
  y += 26;
  doc.setTextColor(0);
  doc.setFontSize(13);
  doc.text(ascii(c.name), 40, y);
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(ascii(`Roll no ${c.roll_no}   |   ${c.batches.map((b) => b.name).join(", ")}`), 40, y + 16, { maxWidth: W - 80 });
  y += 44;

  // Big percentage and the counts.
  const low = c.pct !== null && c.pct < 75;
  doc.setFontSize(40);
  doc.setTextColor(low ? 200 : 14, low ? 32 : 122, low ? 43 : 85);
  doc.text(c.pct === null ? "-" : `${c.pct}%`, 40, y + 30);
  doc.setFontSize(11);
  doc.setTextColor(0);
  const facts = [
    ["Classes held", String(c.held)],
    ["Attended", String(c.present + c.late)],
    ["Late", String(c.late)],
    ["Absent", String(c.absent)],
    ...(c.extra ? [["Additional classes", String(c.extra)]] : []),
  ];
  facts.forEach(([k, v], i) => {
    const x = 200 + (i % 3) * 120;
    const yy = y + Math.floor(i / 3) * 30;
    doc.setTextColor(110);
    doc.setFontSize(9);
    doc.text(k, x, yy + 8);
    doc.setTextColor(0);
    doc.setFontSize(14);
    doc.text(v, x, yy + 24);
  });
  y += 70;

  autoTable(doc, {
    startY: y,
    head: [["Batch", "Classes", "Attendance"]],
    body: c.batches.map((b) => [ascii(b.name), b.held, b.pct === null ? "drop-in" : `${b.pct}%`]),
    styles: { fontSize: 10, cellPadding: 5 },
    headStyles: { fillColor: [15, 42, 92] },
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right", fontStyle: "bold" } },
  });
  const marks = c.marks; // "Not marked" rows too: they count as absent in the %
  autoTable(doc, {
    startY: (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16,
    head: [["Date", "Batch", "Status", "Reason"]],
    body: marks.map((m) => [
      `${m.date.slice(8)}/${m.date.slice(5, 7)}/${m.date.slice(0, 4)}`,
      ascii(m.batch),
      m.mark === "present" ? "Present" : m.mark === "late" ? "Late" : m.mark === "absent" ? "Absent" : "Not marked",
      ascii(m.note ?? ""),
    ]),
    styles: { fontSize: 9, cellPadding: 4 },
    headStyles: { fillColor: [30, 75, 168] },
    didParseCell: (d) => {
      if (d.section !== "body" || d.column.index !== 2) return;
      const m = marks[d.row.index].mark;
      d.cell.styles.textColor = m === "absent" ? [200, 32, 43] : m === "late" ? [180, 100, 0] : m === "unmarked" ? [120, 120, 120] : [14, 122, 85];
      d.cell.styles.fontStyle = "bold";
    },
  });
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(130);
    doc.text(
      ascii(`${meta.institute}${meta.contact ? `  |  ${meta.contact}` : ""}  |  Attendance % = (present + late) / classes held`),
      40,
      doc.internal.pageSize.getHeight() - 24,
    );
  }
  return Buffer.from(doc.output("arraybuffer"));
}

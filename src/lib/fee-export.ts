import "server-only";
import ExcelJS from "exceljs";
import type { buildFeeReport } from "@/lib/fee-report";

type Report = Awaited<ReturnType<typeof buildFeeReport>>;

const HEAD = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } } as const;
const RED = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDE2E2" } } as const;
const ddmmyyyy = (d: string | null | undefined) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");
const istDate = (ts: string) => ddmmyyyy(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(ts)));
const METHOD: Record<string, string> = { cash: "Cash", upi: "UPI", bank: "NEFT/IMPS/bank", cheque: "Cheque", card: "Card", other: "Other" };
const OUTCOME: Record<string, string> = { promised: "Promised to pay", more_time: "Asked for more time", not_reachable: "Not reachable", dispute: "Disputes the fee", paid: "Paid", other: "Other" };
const KIND: Record<string, string> = { call: "Call", whatsapp: "WhatsApp", in_person: "In person", reminder: "Reminder", payment: "Payment", system: "System" };
const CLOSED: Record<string, string> = { paid: "Fees received", waived: "Waived", left: "Student left", manual: "Closed by hand" };
const FLAG: Record<string, string> = { broken: "Promise broken", due: "Follow up today", new: "Not called yet", waiting: "Waiting", closed: "Closed" };

function header(ws: ExcelJS.Worksheet, cols: { header: string; width: number }[]) {
  ws.columns = cols.map((c) => ({ ...c }));
  const h = ws.getRow(1);
  h.font = { bold: true };
  h.eachCell((c) => (c.fill = HEAD));
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

const MONEY = "₹#,##0.00";

/** Excel workbook: Summary, Receipts, Outstanding, Follow-ups (one row per note). */
export async function feeReportToXlsx(r: Report, meta: { institute: string; from: string; to: string }): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = meta.institute;

  const s = wb.addWorksheet("Summary");
  s.addRow([`${meta.institute}: fee report`]).font = { bold: true, size: 14 };
  s.addRow([`${r.scopeLabel} · collections ${ddmmyyyy(meta.from)} – ${ddmmyyyy(meta.to)} · outstanding as of ${ddmmyyyy(r.today)}`]);
  s.addRow([]);
  for (const [k, v] of [
    ["Received", r.totals.received],
    ["Cheques not cleared", r.totals.pendingCheques],
    ["Bounced cheques", r.totals.bounced],
    ["Overdue today", r.outstanding.reduce((t, o) => t + o.overdue, 0)],
    ["Not yet due", r.outstanding.reduce((t, o) => t + o.upcoming, 0)],
  ] as [string, number][]) {
    const row = s.addRow([k, v]);
    row.getCell(2).numFmt = MONEY;
  }
  s.addRow([]);
  s.addRow(["By account"]).font = { bold: true };
  for (const [k, v] of r.totals.byAccount) s.addRow([k, v]).getCell(2).numFmt = MONEY;
  s.addRow([]);
  s.addRow(["By mode"]).font = { bold: true };
  for (const [k, v] of r.totals.byMethod) s.addRow([METHOD[k] ?? k, v]).getCell(2).numFmt = MONEY;
  s.getColumn(1).width = 28;
  s.getColumn(2).width = 16;

  const rc = wb.addWorksheet("Receipts");
  header(rc, [
    { header: "Date", width: 12 },
    { header: "Receipt no.", width: 11 },
    { header: "Student", width: 26 },
    { header: "Roll no.", width: 18 },
    { header: "Amount", width: 12 },
    { header: "Mode", width: 14 },
    { header: "Reference / UTR / cheque no.", width: 26 },
    { header: "Cheque bank", width: 14 },
    { header: "Cheque status", width: 13 },
    { header: "Into account", width: 24 },
    { header: "For", width: 40 },
    { header: "Received by", width: 16 },
    { header: "Note", width: 24 },
  ]);
  for (const x of r.receipts) {
    const row = rc.addRow([
      ddmmyyyy(x.paid_on),
      x.receipt_no,
      x.students.name,
      x.students.roll_no,
      x.inScope,
      METHOD[x.method] ?? x.method,
      x.reference ?? "",
      x.cheque_bank ?? "",
      x.cheque_status ? { pending: "Not cleared", cleared: "Cleared", bounced: "Bounced" }[x.cheque_status] : "",
      x.payment_accounts?.name ?? "",
      x.fee_payments.map((p) => `${p.fee_dues?.label ?? "-"} (${p.amount})`).join("; "),
      x.staff?.name ?? "",
      x.note ?? "",
    ]);
    row.getCell(5).numFmt = MONEY;
    if (x.cheque_status === "bounced") row.eachCell((c) => (c.fill = RED));
  }

  const os = wb.addWorksheet("Outstanding");
  header(os, [
    { header: "Student", width: 26 },
    { header: "Roll no.", width: 18 },
    { header: "Parent phone", width: 16 },
    { header: "Batches", width: 34 },
    { header: "Overdue", width: 12 },
    { header: "Days overdue", width: 12 },
    { header: "Not yet due", width: 12 },
    { header: "Follow-up", width: 16 },
    { header: "Promised date", width: 13 },
    { header: "Promised amount", width: 14 },
    { header: "Next follow-up", width: 13 },
    { header: "Last follow-up", width: 13 },
    { header: "What was said", width: 50 },
  ]);
  for (const o of r.outstanding) {
    const c = o.case;
    const row = os.addRow([
      o.student.name,
      o.student.roll_no,
      o.student.parent_phone,
      o.batches.join(", "),
      o.overdue,
      o.daysOverdue || "",
      o.upcoming,
      c ? FLAG[c.flag] : "",
      ddmmyyyy(c?.promise?.date),
      c?.promise?.amount ?? "",
      ddmmyyyy(c?.next),
      c?.last ? istDate(c.last.created_at) : "",
      c?.last ? [c.last.spoke_with, c.last.outcome && OUTCOME[c.last.outcome], c.last.remark].filter(Boolean).join(" · ") : "",
    ]);
    row.getCell(5).numFmt = MONEY;
    row.getCell(7).numFmt = MONEY;
    if (c?.flag === "broken") row.eachCell((x) => (x.fill = RED));
  }

  const fu = wb.addWorksheet("Follow-ups");
  header(fu, [
    { header: "Student", width: 26 },
    { header: "Roll no.", width: 18 },
    { header: "Case opened", width: 12 },
    { header: "Case status", width: 16 },
    { header: "Closed on", width: 12 },
    { header: "Date", width: 12 },
    { header: "Type", width: 11 },
    { header: "By", width: 16 },
    { header: "Spoke with", width: 11 },
    { header: "Outcome", width: 18 },
    { header: "Promised date", width: 13 },
    { header: "Promised amount", width: 14 },
    { header: "Next follow-up", width: 13 },
    { header: "Remarks", width: 60 },
  ]);
  for (const c of r.cases) {
    for (const n of c.notes) {
      fu.addRow([
        c.student.name,
        c.student.roll_no,
        istDate(c.opened_at),
        c.status === "open" ? FLAG[c.flag] : c.closed_reason ? CLOSED[c.closed_reason] : "Closed",
        c.closed_at ? istDate(c.closed_at) : "",
        istDate(n.created_at),
        KIND[n.kind],
        n.staff?.name ?? "",
        n.spoke_with ?? "",
        n.outcome ? OUTCOME[n.outcome] : "",
        ddmmyyyy(n.promised_date),
        n.promised_amount ?? "",
        ddmmyyyy(n.next_followup_date),
        n.remark ?? "",
      ]);
    }
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

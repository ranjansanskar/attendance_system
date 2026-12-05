"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildReport, parseRange } from "@/lib/reports";
import { reportFilters } from "@/lib/report-scope";
import { periodLabel } from "@/lib/report-insights";
import { queueAttendanceReports, whatsappBlocked } from "@/lib/notifications";
import { todayIST } from "@/lib/time";

export type SendReportResult = { ok?: string; error?: string };

/** Reports page (admins): queue a WhatsApp attendance report to every parent in the report. Rebuilt here, not trusted from the page. */
export async function sendReportToParents(f: { from: string; to: string; batch: string | null; centre: string | null }): Promise<SendReportResult> {
  const { staff } = await requireAdmin();
  const db = createAdminClient();
  const blocked = await whatsappBlocked(db);
  if (blocked) return { error: blocked };
  const { from, to } = parseRange(todayIST(), f.from, f.to);
  const scope = await reportFilters(db, { batch: f.batch, centre: f.centre });
  const report = await buildReport(db, from, to, scope.batchId, scope.allowed);
  const students = report.students
    .filter((s) => s.held > 0 && s.pct !== null)
    .map((s) => ({ id: s.id, name: s.name, parent_phone: s.parent_phone, attended: s.present + s.late, held: s.held, pct: s.pct! }));
  const queued = await queueAttendanceReports(db, students, { from, to, label: periodLabel(from, to) }, staff.id);
  revalidatePath("/admin/alerts");
  const already = students.length - queued;
  return {
    ok:
      `${queued} report${queued === 1 ? "" : "s"} queued; they go out over the next few minutes (see the Alerts page).` +
      (already ? ` ${already} parent${already === 1 ? " was" : "s were"} already sent this period's report.` : ""),
  };
}

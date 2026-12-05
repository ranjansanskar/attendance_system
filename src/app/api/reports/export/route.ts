import { NextResponse, type NextRequest } from "next/server";
import { kioskAccount } from "@/lib/auth";
import { reportFilters } from "@/lib/report-scope";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildReport, parseRange } from "@/lib/reports";
import { reportToPdf, reportToXlsx } from "@/lib/report-export";
import { todayIST } from "@/lib/time";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/reports/export?format=xlsx|pdf&from=&to=&batch=&min= (admins and teachers). */
export async function GET(request: NextRequest) {
  const account = await kioskAccount();
  if (!account || account.role === "kiosk") return NextResponse.json({ error: "Staff login required" }, { status: 401 });

  const p = request.nextUrl.searchParams;
  const format = p.get("format") === "pdf" ? "pdf" : "xlsx";
  const { from, to } = parseRange(todayIST(), p.get("from") ?? undefined, p.get("to") ?? undefined);
  const minPct = Math.min(100, Math.max(1, Number(p.get("min")) || 75));

  const db = createAdminClient();
  const f = await reportFilters(db, { batch: p.get("batch"), centre: p.get("centre") });
  if (p.get("batch") && !f.batchId) return NextResponse.json({ error: "Not your batch" }, { status: 403 });
  const { data: settings } = await db.from("app_settings").select("institute_name").eq("id", 1).single();

  const report = await buildReport(db, from, to, f.batchId, f.allowed);
  const batchLabel = f.batchName ?? (f.centreName ? `${f.centreName} (all batches)` : f.scope ? "All my batches" : "All");
  const meta = { institute: settings?.institute_name ?? "Ranjan Tutorials", batchLabel, minPct };
  const batch = f.batchName ? { name: f.batchName } : f.centreName ? { name: f.centreName } : null;
  const slug = (batch?.name ?? "all-batches").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  const filename = `attendance_${slug}_${from}_to_${to}.${format}`;

  const body =
    format === "pdf" ? reportToPdf(report, meta) : await reportToXlsx(report, meta);
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type":
        format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}

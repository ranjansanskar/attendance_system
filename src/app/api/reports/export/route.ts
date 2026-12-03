import { NextResponse, type NextRequest } from "next/server";
import { allowedBatchIds, kioskAccount } from "@/lib/auth";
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
  const scope = await allowedBatchIds(); // null = admin (all batches)
  const asked = p.get("batch");
  if (asked && scope && !scope.includes(asked)) return NextResponse.json({ error: "Not your batch" }, { status: 403 });
  const [{ data: settings }, { data: batch }] = await Promise.all([
    db.from("app_settings").select("institute_name").eq("id", 1).single(),
    p.get("batch") ? db.from("batches").select("id, name").eq("id", p.get("batch")!).maybeSingle() : Promise.resolve({ data: null }),
  ]);

  const report = await buildReport(db, from, to, batch?.id ?? null, scope);
  const meta = { institute: settings?.institute_name ?? "Ranjan Tutorials", batchLabel: batch?.name ?? (scope ? "All my batches" : "All"), minPct };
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

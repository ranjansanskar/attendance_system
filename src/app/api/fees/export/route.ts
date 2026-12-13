import { NextResponse, type NextRequest } from "next/server";
import { isAdminRole, kioskAccount } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildFeeReport } from "@/lib/fee-report";
import { feeReportToXlsx } from "@/lib/fee-export";
import { todayIST } from "@/lib/time";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const isDate = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** GET /api/fees/export?from=&to=&batch=&centre=&account=&method= (admin, boss, director). */
export async function GET(request: NextRequest) {
  const account = await kioskAccount();
  if (!account || !isAdminRole(account.role)) return NextResponse.json({ error: "Admin login required" }, { status: 401 });

  const p = request.nextUrl.searchParams;
  const today = todayIST();
  const from = isDate(p.get("from")) ? p.get("from")! : `${today.slice(0, 7)}-01`;
  const to = isDate(p.get("to")) && p.get("to")! >= from ? p.get("to")! : today;
  const db = createAdminClient();
  const [r, { data: s }] = await Promise.all([
    buildFeeReport(db, {
      from,
      to,
      batch: p.get("batch") || undefined,
      centre: p.get("centre") || undefined,
      account: p.get("account") || undefined,
      method: p.get("method") || undefined,
      today,
    }),
    db.from("app_settings").select("institute_name").eq("id", 1).single(),
  ]);
  const body = await feeReportToXlsx(r, { institute: s?.institute_name ?? "Ranjan Tutorials", from, to });
  const slug = r.scopeLabel.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="fees_${slug}_${from}_to_${to}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}

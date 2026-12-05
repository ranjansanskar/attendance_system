import { NextResponse, type NextRequest } from "next/server";
import { kioskAccount } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildReport, parseRange } from "@/lib/reports";
import { reportFilters } from "@/lib/report-scope";
import { periodLabel, studentCards } from "@/lib/report-insights";
import { studentReportPdf } from "@/lib/report-export";
import { formatPhone } from "@/lib/phone";
import { todayIST } from "@/lib/time";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** GET /api/reports/student?student=&from=&to= : one student's attendance as a one-page PDF for the parent. */
export async function GET(request: NextRequest) {
  const account = await kioskAccount();
  if (!account || account.role === "kiosk") return NextResponse.json({ error: "Staff login required" }, { status: 401 });
  const p = request.nextUrl.searchParams;
  const studentId = p.get("student") ?? "";
  const { from, to } = parseRange(todayIST(), p.get("from") ?? undefined, p.get("to") ?? undefined);

  const db = createAdminClient();
  const { allowed } = await reportFilters(db, {}); // teachers: their batches only
  const { data: memberships } = await db.from("student_batches").select("batch_id").eq("student_id", studentId);
  const ids = (memberships ?? []).map((m) => m.batch_id as string).filter((b) => !allowed || allowed.includes(b));
  if (ids.length === 0) return NextResponse.json({ error: "Student not found" }, { status: 404 });

  const report = await buildReport(db, from, to, null, ids);
  const card = studentCards(report).find((c) => c.id === studentId);
  if (!card) return NextResponse.json({ error: "Student not found" }, { status: 404 });

  const { data: settings } = await db.from("app_settings").select("institute_name, contact_phone").eq("id", 1).single();
  let logo: Uint8Array | null = null;
  try {
    const res = await fetch(new URL("/logo.jpg", request.url));
    if (res.ok) logo = new Uint8Array(await res.arrayBuffer());
  } catch {}

  const pdf = studentReportPdf(card, {
    institute: settings?.institute_name ?? "Ranjan Tutorials",
    period: periodLabel(from, to),
    contact: settings?.contact_phone ? formatPhone(settings.contact_phone) : null,
    logo,
  });
  const slug = card.name.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="attendance_${slug}_${from}_to_${to}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}

import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { kioskAccount } from "@/lib/auth";
import { currentQrToken } from "@/lib/qr";
import { nowIST } from "@/lib/time";
import { isOpenAt } from "@/lib/checkin";
import { batchesOnDay, type Schedule } from "@/lib/schedule";

export const dynamic = "force-dynamic";

/**
 * Current QR code for the entrance kiosk + live check-in feed. Staff login required,
 * so only an institute device can display a valid code.
 */
export async function GET(request: NextRequest) {
  const staff = await kioskAccount();
  if (!staff) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  // Kiosk accounts can't read the tables directly (RLS); read with the server key after the role check.
  const supabase = createAdminClient();

  const { token, expiresAt } = currentQrToken();
  const { date, weekday, minutes } = nowIST();

  const [{ data: batches }, { data: recent }] = await Promise.all([
    supabase.from("batches").select("id, name, schedule").eq("active", true),
    supabase
      .from("attendance")
      .select("id, status, checked_in_at, students(name, roll_no), batch_sessions!inner(session_date, batches(name))")
      .eq("batch_sessions.session_date", date)
      .not("checked_in_at", "is", null)
      .order("checked_in_at", { ascending: false })
      .limit(8),
  ]);

  const openNow = batchesOnDay((batches ?? []) as { id: string; name: string; schedule: Schedule }[], weekday)
    .filter((b) => isOpenAt(b, minutes))
    .map((b) => ({ name: b.name, start_time: b.start_time, end_time: b.end_time }));

  const feed = ((recent ?? []) as unknown as {
    id: string;
    status: string;
    checked_in_at: string;
    students: { name: string; roll_no: string };
    batch_sessions: { batches: { name: string } };
  }[]).map((r) => ({
    id: r.id,
    name: r.students.name,
    roll_no: r.students.roll_no,
    status: r.status,
    checked_in_at: r.checked_in_at,
    batch: r.batch_sessions.batches.name,
  }));

  return NextResponse.json(
    {
      url: `${request.nextUrl.origin}/s/scan?t=${encodeURIComponent(token)}`,
      expiresAt,
      serverNow: Date.now(),
      openNow,
      recent: feed,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

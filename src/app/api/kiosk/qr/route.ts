import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { allowedBatchIds, kioskAccount } from "@/lib/auth";
import { currentQrToken } from "@/lib/qr";
import { nowIST, toMinutes } from "@/lib/time";
import { isOpenAt } from "@/lib/checkin";
import { batchesOnDay, type Schedule } from "@/lib/schedule";
import { loadOverrides } from "@/lib/class-overrides";

export const dynamic = "force-dynamic";

/**
 * Current QR code for the entrance kiosk + live check-in feed. Staff login required,
 * so only an institute device can display a valid code.
 *
 * Every open batch gets its own code. `?batch=<id>` picks which one to show (the kiosk's batch buttons);
 * without it, or if that batch has closed, the batch starting closest to now is shown.
 * Opened with a teacher's login, only that teacher's batches are shown, and no code at all when none of them is open
 * (an all-batches code would let any student check in).
 */
export async function GET(request: NextRequest) {
  const staff = await kioskAccount();
  if (!staff) return NextResponse.json({ error: "Not logged in" }, { status: 401 });
  // Kiosk accounts can't read the tables directly (RLS); read with the server key after the role check.
  const supabase = createAdminClient();
  const { date, weekday, minutes } = nowIST();
  const mine = staff.role === "teacher" ? ((await allowedBatchIds()) ?? []) : null;
  const none = ["00000000-0000-0000-0000-000000000000"];

  let recentQ = supabase
    .from("attendance")
    .select("id, status, checked_in_at, guest_status, students(name, roll_no), batch_sessions!inner(session_date, batch_id, batches(name))")
    .eq("batch_sessions.session_date", date)
    .not("checked_in_at", "is", null);
  if (mine) recentQ = recentQ.in("batch_sessions.batch_id", mine.length ? mine : none);
  const [{ data: batches }, { data: recent }, overrides] = await Promise.all([
    supabase.from("batches").select("id, name, schedule").eq("active", true),
    recentQ.order("checked_in_at", { ascending: false }).limit(8),
    loadOverrides(supabase, date),
  ]);

  const open = batchesOnDay((batches ?? []) as { id: string; name: string; schedule: Schedule }[], weekday, overrides)
    .filter((b) => isOpenAt(b, minutes) && (!mine || mine.includes(b.id)))
    .sort((a, b) => Math.abs(toMinutes(a.start_time) - minutes) - Math.abs(toMinutes(b.start_time) - minutes));
  const ids = open.map((b) => b.id);

  // Counter per open batch: active students enrolled, and how many are in (present or late) today.
  const [{ data: members }, { data: marks }] = ids.length
    ? await Promise.all([
        supabase.from("student_batches").select("batch_id, students!inner(active)").in("batch_id", ids).eq("students.active", true),
        supabase
          .from("attendance")
          .select("status, guest_status, batch_sessions!inner(batch_id, session_date)")
          .eq("batch_sessions.session_date", date)
          .in("batch_sessions.batch_id", ids)
          .in("status", ["present", "late"]),
      ])
    : [{ data: [] }, { data: [] }];
  const total = new Map<string, number>();
  for (const m of (members ?? []) as { batch_id: string }[]) total.set(m.batch_id, (total.get(m.batch_id) ?? 0) + 1);
  // Guests are counted separately ("+2 guests"), never in the batch's own count.
  const inCount = new Map<string, number>();
  const guestCount = new Map<string, number>();
  for (const a of (marks ?? []) as unknown as { guest_status: string | null; batch_sessions: { batch_id: string } }[]) {
    if (a.guest_status === "rejected") continue;
    const m = a.guest_status ? guestCount : inCount;
    m.set(a.batch_sessions.batch_id, (m.get(a.batch_sessions.batch_id) ?? 0) + 1);
  }

  const asked = request.nextUrl.searchParams.get("batch");
  const selected = open.find((b) => b.id === asked) ?? open[0] ?? null;
  // One batch open: still a batch code, so a student of another batch can't use it by mistake.
  // A teacher's login with none of their batches open gets no code.
  const { token, expiresAt } = mine && !selected ? { token: null, expiresAt: Date.now() + 15_000 } : currentQrToken(selected?.id ?? null);

  const openNow = open
    .map((b) => ({
      id: b.id,
      name: b.name,
      start_time: b.start_time,
      end_time: b.end_time,
      checkedIn: inCount.get(b.id) ?? 0,
      total: total.get(b.id) ?? 0,
      guests: guestCount.get(b.id) ?? 0,
    }))
    .sort((a, b) => a.start_time.localeCompare(b.start_time));

  const feed = ((recent ?? []) as unknown as {
    id: string;
    status: string;
    checked_in_at: string;
    guest_status: string | null;
    students: { name: string; roll_no: string };
    batch_sessions: { batches: { name: string } };
  }[]).map((r) => ({
    id: r.id,
    name: r.students.name,
    roll_no: r.students.roll_no,
    status: r.status,
    checked_in_at: r.checked_in_at,
    batch: r.batch_sessions.batches.name,
    guest: !!r.guest_status,
  }));

  return NextResponse.json(
    {
      url: token ? `${request.nextUrl.origin}/s/scan?t=${encodeURIComponent(token)}` : null,
      onlyMine: !!mine,
      expiresAt,
      serverNow: Date.now(),
      selectedBatchId: selected?.id ?? null,
      openNow,
      recent: feed,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

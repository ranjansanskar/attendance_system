import { NextResponse } from "next/server";
import { kioskAccount } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { OPENS_BEFORE_MIN } from "@/lib/checkin";
import { nowIST, toMinutes } from "@/lib/time";

export const dynamic = "force-dynamic";

/**
 * Kiosk name list: students of every batch open for check-in right now, with whether they are
 * already marked and whether their face is registered. Students tap their own name, then the face
 * check confirms it's really them.
 */
export async function GET() {
  if (!(await kioskAccount())) return NextResponse.json({ error: "Kiosk is logged out." }, { status: 401 });
  const db = createAdminClient();
  const { date, weekday, minutes } = nowIST();

  const { data: batches } = await db
    .from("batches")
    .select("id, name, days, start_time, end_time")
    .eq("active", true)
    .order("start_time");
  const open = (batches ?? []).filter(
    (b) =>
      (b.days as number[]).includes(weekday) &&
      minutes >= toMinutes(b.start_time) - OPENS_BEFORE_MIN &&
      minutes <= toMinutes(b.end_time),
  );
  if (open.length === 0) return NextResponse.json({ batches: [] }, { headers: { "Cache-Control": "no-store" } });

  const openIds = open.map((b) => b.id);
  const [{ data: members }, { data: sessions }] = await Promise.all([
    db
      .from("student_batches")
      .select("batch_id, students!inner(id, name, roll_no, active, face_embeddings(count))")
      .in("batch_id", openIds)
      .eq("students.active", true)
      .eq("students.face_embeddings.source", "enrollment"),
    db.from("batch_sessions").select("id, batch_id, status").in("batch_id", openIds).eq("session_date", date),
  ]);

  const sessionByBatch = new Map((sessions ?? []).map((s) => [s.batch_id, s]));
  const sessionIds = (sessions ?? []).map((s) => s.id);
  const { data: marked } = sessionIds.length
    ? await db.from("attendance").select("session_id, student_id, status").in("session_id", sessionIds)
    : { data: [] as { session_id: string; student_id: string; status: string }[] };
  const markedKey = new Map((marked ?? []).map((m) => [`${m.session_id}:${m.student_id}`, m.status]));

  type Member = {
    batch_id: string;
    students: { id: string; name: string; roll_no: string; face_embeddings: { count: number }[] };
  };

  const result = open.map((b) => {
    const session = sessionByBatch.get(b.id);
    const students = ((members ?? []) as unknown as Member[])
      .filter((m) => m.batch_id === b.id)
      .map((m) => ({
        id: m.students.id,
        name: m.students.name,
        roll_no: m.students.roll_no,
        faceRegistered: (m.students.face_embeddings[0]?.count ?? 0) > 0,
        marked: session ? (markedKey.get(`${session.id}:${m.students.id}`) ?? null) : null,
      }))
      .sort((x, y) => x.name.localeCompare(y.name));
    return {
      id: b.id,
      name: b.name,
      start_time: b.start_time,
      cancelled: session ? session.status !== "scheduled" : false,
      students,
    };
  });

  return NextResponse.json({ batches: result }, { headers: { "Cache-Control": "no-store" } });
}

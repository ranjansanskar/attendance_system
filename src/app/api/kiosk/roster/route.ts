import { NextResponse } from "next/server";
import { allowedBatchIds, kioskAccount } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { isOpenAt } from "@/lib/checkin";
import { nowIST } from "@/lib/time";
import { batchesOnDay, type Schedule } from "@/lib/schedule";
import { loadOverrides } from "@/lib/class-overrides";

export const dynamic = "force-dynamic";

/**
 * Kiosk name list: students of every batch open for check-in right now, with whether they are
 * already marked and whether their face is registered. Students tap their own name, then the face
 * check confirms it's really them. Guests a teacher added for today are listed under the batch they visit.
 * Opened with a teacher's login, only that teacher's batches are listed.
 */
export async function GET() {
  const account = await kioskAccount();
  if (!account) return NextResponse.json({ error: "Kiosk is logged out." }, { status: 401 });
  const mine = account.role === "teacher" ? await allowedBatchIds() : null;
  const db = createAdminClient();
  const { date, weekday, minutes } = nowIST();

  const [{ data: batches }, overrides] = await Promise.all([
    db.from("batches").select("id, name, schedule").eq("active", true),
    loadOverrides(db, date),
  ]);
  // Most recently opened first (latest start time at the top), so the class that just opened is easiest to find.
  const open = batchesOnDay((batches ?? []) as { id: string; name: string; schedule: Schedule }[], weekday, overrides)
    .filter((b) => isOpenAt(b, minutes) && (!mine || mine.includes(b.id)))
    .sort((a, b) => b.start_time.localeCompare(a.start_time) || a.name.localeCompare(b.name));
  if (open.length === 0) return NextResponse.json({ batches: [], onlyMine: !!mine }, { headers: { "Cache-Control": "no-store" } });

  const openIds = open.map((b) => b.id);
  const [{ data: members }, { data: sessions }, { data: guests }] = await Promise.all([
    db
      .from("student_batches")
      .select("batch_id, students!inner(id, name, roll_no, active, face_embeddings(count))")
      .in("batch_id", openIds)
      .eq("students.active", true)
      .eq("students.face_embeddings.source", "enrollment"),
    db.from("batch_sessions").select("id, batch_id, status").in("batch_id", openIds).eq("session_date", date),
    db
      .from("batch_guests")
      .select("batch_id, students!inner(id, name, roll_no, active, face_embeddings(count))")
      .in("batch_id", openIds)
      .eq("session_date", date)
      .eq("students.active", true)
      .eq("students.face_embeddings.source", "enrollment"),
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
    const toRow = (m: Member, guest: boolean) => ({
      id: m.students.id,
      name: m.students.name,
      roll_no: m.students.roll_no,
      faceRegistered: (m.students.face_embeddings[0]?.count ?? 0) > 0,
      marked: session ? (markedKey.get(`${session.id}:${m.students.id}`) ?? null) : null,
      guest,
    });
    const own = ((members ?? []) as unknown as Member[]).filter((m) => m.batch_id === b.id);
    const ownIds = new Set(own.map((m) => m.students.id));
    const students = [
      ...own.map((m) => toRow(m, false)),
      ...((guests ?? []) as unknown as Member[])
        .filter((g) => g.batch_id === b.id && !ownIds.has(g.students.id))
        .map((g) => toRow(g, true)),
    ].sort((x, y) => x.name.localeCompare(y.name));
    return {
      id: b.id,
      name: b.name,
      start_time: b.start_time,
      cancelled: session ? session.status !== "scheduled" : false,
      students,
    };
  });

  return NextResponse.json({ batches: result, onlyMine: !!mine }, { headers: { "Cache-Control": "no-store" } });
}

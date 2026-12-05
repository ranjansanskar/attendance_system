import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { firstStart, formatSchedule, type Schedule } from "@/lib/schedule";

export type Mark = "present" | "late" | "absent" | "unmarked";
export const MARK_LETTER: Record<Mark, string> = { present: "P", late: "L", absent: "A", unmarked: "–" };

export type StudentRow = {
  id: string;
  name: string;
  roll_no: string;
  parent_phone: string;
  batches: string[];
  held: number; // classes held in the student's batches
  present: number;
  late: number;
  absent: number;
  unmarked: number;
  pct: number | null; // (present + late) / held
  extra: number; // additional classes: approved guest visits to other batches + drop-in (doubts / test) visits; not part of pct
};

export type Report = {
  from: string;
  to: string;
  totals: { held: number; present: number; late: number; absent: number; unmarked: number; pct: number | null };
  students: StudentRow[]; // lowest attendance first
  batches: { id: string; name: string; timings: string; held: number; pct: number | null }[];
  days: { date: string; pct: number | null; marks: number }[];
  /** Per batch: students × dates, for the register sheet. */
  registers: {
    batch: { id: string; name: string; timings: string };
    dates: string[];
    rows: {
      id: string;
      name: string;
      roll_no: string;
      cells: Record<string, Mark>;
      /** Reason a teacher recorded for a date (any status), keyed like `cells`. */
      notes: Record<string, string>;
      pct: number | null;
    }[];
  }[];
  /** Every record in the range with a reason (present, late or absent), newest first. */
  reasons: ReasonRow[];
};

export type ReasonRow = {
  date: string;
  batch: string;
  student_id: string;
  name: string;
  roll_no: string;
  parent_phone: string;
  status: "present" | "late" | "absent";
  reason: string;
  by: string | null;
};

const pct = (attended: number, held: number) => (held ? Math.round((attended / held) * 1000) / 10 : null);

/** Supabase returns at most 1000 rows per request; page through everything. */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

function chunks<T>(arr: T[], size: number): T[][] {
  const res: T[][] = [];
  for (let i = 0; i < arr.length; i += size) res.push(arr.slice(i, i + size));
  return res;
}

/**
 * Attendance between two dates (inclusive), optionally for one batch.
 * A class counts as "held" when it wasn't cancelled and at least one student has a record for it
 * (after the absent cutoff every student has one). Active students only.
 */
/** `allowed`: limit to these batches (a teacher's); null = all batches. */
export async function buildReport(
  db: SupabaseClient,
  from: string,
  to: string,
  batchId?: string | null,
  allowed: string[] | null = null,
): Promise<Report> {
  let bq = db.from("batches").select("id, name, schedule, drop_in");
  if (batchId) bq = bq.eq("id", batchId);
  if (allowed) bq = bq.in("id", allowed);
  const { data: batchRows } = await bq;
  const batches = ((batchRows ?? []) as { id: string; name: string; schedule: Schedule; drop_in: boolean }[])
    .sort((a, b) => firstStart(a.schedule).localeCompare(firstStart(b.schedule)))
    .map((b) => ({ id: b.id, name: b.name, timings: formatSchedule(b.schedule) }));
  // Drop-in (doubts / test) batches: shown in their register, but a visit counts as an additional class, not in the %.
  const dropIn = new Set(((batchRows ?? []) as { id: string; drop_in: boolean }[]).filter((b) => b.drop_in).map((b) => b.id));
  const dropInVisits = new Map<string, number>();
  const batchIds = batches.map((b) => b.id);

  type Session = { id: string; batch_id: string; session_date: string };
  type Att = {
    session_id: string;
    student_id: string;
    status: "present" | "late" | "absent";
    note: string | null;
    staff: { name: string } | null;
  };
  type Member = { batch_id: string; students: { id: string; name: string; roll_no: string; parent_phone: string; active: boolean } };

  const sessions = batchIds.length
    ? await fetchAll<Session>((a, b) =>
        db
          .from("batch_sessions")
          .select("id, batch_id, session_date")
          .in("batch_id", batchIds)
          .eq("status", "scheduled")
          .gte("session_date", from)
          .lte("session_date", to)
          .order("session_date")
          .range(a, b),
      )
    : [];

  const attendance: Att[] = [];
  for (const ids of chunks(sessions.map((s) => s.id), 150)) {
    attendance.push(
      ...(await fetchAll<Att>((a, b) =>
        db
          .from("attendance")
          .select("session_id, student_id, status, note, staff:marked_by(name)")
          .in("session_id", ids)
          .is("guest_status", null) // guests never count toward a batch (or towards "held")
          .range(a, b),
      )),
    );
  }

  const members = batchIds.length
    ? await fetchAll<Member>((a, b) =>
        db
          .from("student_batches")
          .select("batch_id, students!inner(id, name, roll_no, parent_phone, active)")
          .in("batch_id", batchIds)
          .eq("students.active", true)
          .range(a, b),
      )
    : [];

  // Held classes = sessions with at least one record.
  const markBySession = new Map<string, Map<string, Att["status"]>>();
  for (const a of attendance) {
    if (!markBySession.has(a.session_id)) markBySession.set(a.session_id, new Map());
    markBySession.get(a.session_id)!.set(a.student_id, a.status);
  }
  const noteOf = new Map<string, { note: string; by: string | null }>(); // "session:student" → reason + who marked
  for (const a of attendance) {
    if (a.note?.trim()) noteOf.set(`${a.session_id}:${a.student_id}`, { note: a.note.trim(), by: a.staff?.name ?? null });
  }
  const held = sessions.filter((s) => markBySession.has(s.id));
  const heldByBatch = new Map<string, Session[]>();
  for (const s of held) heldByBatch.set(s.batch_id, [...(heldByBatch.get(s.batch_id) ?? []), s]);

  const batchName = new Map(batches.map((b) => [b.id, b.name]));
  const studentMap = new Map<string, StudentRow>();
  const dayAgg = new Map<string, { attended: number; total: number }>();
  const batchAgg = new Map<string, { attended: number; total: number }>();

  const reasons: ReasonRow[] = [];
  const registers: Report["registers"] = batches.map((b) => {
    const bSessions = heldByBatch.get(b.id) ?? [];
    const dates = bSessions.map((s) => s.session_date);
    const rows = members
      .filter((m) => m.batch_id === b.id)
      .map((m) => m.students)
      .sort((x, y) => x.roll_no.localeCompare(y.roll_no, undefined, { numeric: true }))
      .map((st) => {
        const cells: Record<string, Mark> = {};
        const notes: Record<string, string> = {};
        let attended = 0;
        for (const s of bSessions) {
          const mark: Mark = markBySession.get(s.id)?.get(st.id) ?? "unmarked";
          cells[s.session_date] = mark;
          const note = noteOf.get(`${s.id}:${st.id}`);
          if (note && mark !== "unmarked") {
            notes[s.session_date] = note.note;
            reasons.push({
              date: s.session_date,
              batch: b.name,
              student_id: st.id,
              name: st.name,
              roll_no: st.roll_no,
              parent_phone: st.parent_phone,
              status: mark,
              reason: note.note,
              by: note.by,
            });
          }
          const ok = mark === "present" || mark === "late";
          if (ok) attended++;
          if (dropIn.has(b.id)) {
            if (ok) dropInVisits.set(st.id, (dropInVisits.get(st.id) ?? 0) + 1);
            continue;
          }

          const row =
            studentMap.get(st.id) ??
            studentMap
              .set(st.id, { id: st.id, name: st.name, roll_no: st.roll_no, parent_phone: st.parent_phone, batches: [], held: 0, present: 0, late: 0, absent: 0, unmarked: 0, pct: null, extra: 0 })
              .get(st.id)!;
          row.held++;
          row[mark]++;

          const d = dayAgg.get(s.session_date) ?? { attended: 0, total: 0 };
          d.total++;
          if (ok) d.attended++;
          dayAgg.set(s.session_date, d);

          const ba = batchAgg.get(b.id) ?? { attended: 0, total: 0 };
          ba.total++;
          if (ok) ba.attended++;
          batchAgg.set(b.id, ba);
        }
        // Students in a batch with no classes held yet still appear in the list.
        const row =
          studentMap.get(st.id) ??
          studentMap
            .set(st.id, { id: st.id, name: st.name, roll_no: st.roll_no, parent_phone: st.parent_phone, batches: [], held: 0, present: 0, late: 0, absent: 0, unmarked: 0, pct: null, extra: 0 })
            .get(st.id)!;
        if (!row.batches.includes(batchName.get(b.id)!)) row.batches.push(batchName.get(b.id)!);
        return { id: st.id, name: st.name, roll_no: st.roll_no, cells, notes, pct: dropIn.has(b.id) ? null : pct(attended, bSessions.length) };
      });
    return { batch: b, dates, rows };
  });

  // Additional classes: approved guest visits to other batches in the range. Shown on their own, never in the %.
  const extraBy = new Map<string, number>();
  for (const part of chunks([...studentMap.keys()], 150)) {
    const rows = await fetchAll<{ student_id: string }>((a, b) =>
      db
        .from("attendance")
        .select("student_id, batch_sessions!inner(session_date)")
        .in("student_id", part)
        .eq("guest_status", "approved")
        .gte("batch_sessions.session_date", from)
        .lte("batch_sessions.session_date", to)
        .range(a, b),
    );
    for (const r of rows) extraBy.set(r.student_id, (extraBy.get(r.student_id) ?? 0) + 1);
  }

  const students = [...studentMap.values()]
    .map((s) => ({ ...s, pct: pct(s.present + s.late, s.held), extra: (extraBy.get(s.id) ?? 0) + (dropInVisits.get(s.id) ?? 0) }))
    .sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101) || a.name.localeCompare(b.name));

  const totals = students.reduce(
    (t, s) => ({
      held: t.held + s.held,
      present: t.present + s.present,
      late: t.late + s.late,
      absent: t.absent + s.absent,
      unmarked: t.unmarked + s.unmarked,
    }),
    { held: 0, present: 0, late: 0, absent: 0, unmarked: 0 },
  );

  return {
    from,
    to,
    totals: { ...totals, pct: pct(totals.present + totals.late, totals.held) },
    students,
    batches: batches.map((b) => {
      const a = batchAgg.get(b.id);
      return { ...b, held: heldByBatch.get(b.id)?.length ?? 0, pct: a ? pct(a.attended, a.total) : null };
    }),
    days: [...dayAgg.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, d]) => ({ date, pct: pct(d.attended, d.total), marks: d.total })),
    registers,
    reasons: reasons.sort((a, b) => b.date.localeCompare(a.date) || a.batch.localeCompare(b.batch) || a.name.localeCompare(b.name)),
  };
}

/** Validates ?from=&to= (YYYY-MM-DD), defaulting to this month so far. Max one year. */
export function parseRange(today: string, fromRaw?: string, toRaw?: string) {
  const ok = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
  let to = ok(toRaw) ? toRaw! : today;
  if (to > today) to = today;
  let from = ok(fromRaw) ? fromRaw! : `${today.slice(0, 7)}-01`;
  if (from > to) from = to;
  const minFrom = new Date(Date.parse(to) - 365 * 86_400_000).toISOString().slice(0, 10);
  if (from < minFrom) from = minFrom;
  return { from, to };
}

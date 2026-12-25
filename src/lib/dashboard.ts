import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isOpenAt } from "@/lib/checkin";
import { batchesOnDay, overrideLabel, type Schedule } from "@/lib/schedule";
import { loadOverrides } from "@/lib/class-overrides";
import { buildReport, type Mark } from "@/lib/reports";
import { listCentres } from "@/lib/centre";
import { nowIST, toMinutes, weekdayOf } from "@/lib/time";

/*
 * Everything the dashboard shows, for the batches this person can see, optionally one centre.
 * Read with the server key, so every query is limited to `viewIds` here (teachers: their own batches).
 */

export const GRID_DAYS = 30;
export const LOW_PCT = 75;
export const ABSENT_RUN = 3;
/** Fewer classes than this in the last 30 days: too early to call someone "below 75%". */
const MIN_HELD = 4;

export type DashBatch = {
  id: string;
  name: string;
  centre_id: string | null;
  drop_in: boolean;
  teachers: number;
  total: number;
  start_time: string;
  end_time: string;
};

export type TodayBatch = DashBatch & {
  present: number;
  late: number;
  absent: number;
  state: "upcoming" | "live" | "done" | "off";
  offLabel?: string;
  note?: string | null;
  /** Set for a rescheduled or extra class today, e.g. "Extra class", "Moved from 24 Dec". */
  changeLabel?: string;
};

export type FollowUp = {
  id: string;
  name: string;
  roll_no: string;
  parent_phone: string;
  batches: string[];
  pct: number | null;
  held: number;
  absentRun: number;
};

export type GridRow = { id: string; name: string; centre_id: string | null; cells: Record<string, { attended: number; marked: number }> };

export type CentreSummary = {
  id: string;
  name: string;
  students: number;
  classesToday: number;
  todayAttended: number;
  todayMarked: number;
  absentToday: number;
  monthAttended: number;
  monthMarked: number;
  noTeacher: number;
};

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export async function loadDashboard(
  db: SupabaseClient,
  opts: { scope: string[] | null; centre: string | null; isAdmin: boolean; now?: Date },
) {
  const { date: today, minutes: nowMin } = nowIST(opts.now);
  const weekday = weekdayOf(today);

  const [centres, { data: batchRows }] = await Promise.all([
    listCentres(db),
    db.from("batches").select("id, name, schedule, centre_id, drop_in, student_batches(count), batch_teachers(staff_id)").eq("active", true),
  ]);

  type Row = {
    id: string;
    name: string;
    schedule: Schedule;
    centre_id: string | null;
    drop_in: boolean;
    student_batches: { count: number }[];
    batch_teachers: { staff_id: string }[];
  };
  const mine = ((batchRows ?? []) as Row[]).filter((b) => !opts.scope || opts.scope.includes(b.id));
  // Centre tabs only make sense if this person's batches are in more than one centre.
  const myCentres = (centres ?? []).filter((c) => mine.some((b) => b.centre_id === c.id));
  const centre = opts.centre && myCentres.some((c) => c.id === opts.centre) ? opts.centre : null;
  const view = centre ? mine.filter((b) => b.centre_id === centre) : mine;
  const viewIds = view.map((b) => b.id);
  const regularIds = view.filter((b) => !b.drop_in).map((b) => b.id);
  const none = ["00000000-0000-0000-0000-000000000000"];
  const ids = viewIds.length ? viewIds : none;

  const shape = (b: Row & { start_time: string; end_time: string }): DashBatch => ({
    id: b.id,
    name: b.name,
    centre_id: b.centre_id,
    drop_in: b.drop_in,
    teachers: b.batch_teachers.length,
    total: b.student_batches[0]?.count ?? 0,
    start_time: b.start_time,
    end_time: b.end_time,
  });

  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const from = addDays(today, -(GRID_DAYS - 1));

  const [sessions, marks, members, failedAlerts, failedNotes, report, overrides] = await Promise.all([
    db.from("batch_sessions").select("batch_id, status, note").eq("session_date", today).in("batch_id", ids),
    db
      .from("attendance")
      .select("status, batch_sessions!inner(batch_id, session_date)")
      .eq("batch_sessions.session_date", today)
      .in("batch_sessions.batch_id", ids)
      .is("guest_status", null),
    db.from("student_batches").select("batch_id, student_id, students!inner(active)").in("batch_id", ids).eq("students.active", true),
    opts.isAdmin
      ? db.from("alerts").select("id", { count: "exact", head: true }).eq("status", "failed").gte("created_at", since)
      : Promise.resolve({ count: 0 }),
    opts.isAdmin
      ? db.from("notifications").select("id", { count: "exact", head: true }).eq("status", "failed").gte("created_at", since)
      : Promise.resolve({ count: 0 }),
    regularIds.length ? buildReport(db, from, today, null, regularIds) : Promise.resolve(null),
    loadOverrides(db, today, viewIds),
  ]);

  // ---- today ----
  const statusOf = new Map((sessions.data ?? []).map((s) => [s.batch_id as string, s as { status: string; note: string | null }]));
  const counts = new Map<string, { present: number; late: number; absent: number }>();
  for (const m of (marks.data ?? []) as unknown as { status: "present" | "late" | "absent"; batch_sessions: { batch_id: string } }[]) {
    const c = counts.get(m.batch_sessions.batch_id) ?? { present: 0, late: 0, absent: 0 };
    c[m.status]++;
    counts.set(m.batch_sessions.batch_id, c);
  }
  const todays: TodayBatch[] = batchesOnDay(view, weekday, overrides).map((b) => {
    const s = statusOf.get(b.id);
    const off = !!s && s.status !== "scheduled";
    return {
      ...shape(b),
      ...(counts.get(b.id) ?? { present: 0, late: 0, absent: 0 }),
      state: off ? "off" : isOpenAt(b, nowMin) ? "live" : nowMin > toMinutes(b.end_time) ? "done" : "upcoming",
      offLabel: off ? (s!.status === "holiday" ? "Holiday" : "Cancelled") : undefined,
      note: s?.note ?? null,
      changeLabel: b.override ? overrideLabel(b.override, today) : undefined,
    };
  });
  const regularToday = todays.filter((b) => !b.drop_in);
  const dropInToday = todays.filter((b) => b.drop_in);

  // ---- students in view ----
  const memberRows = (members.data ?? []) as unknown as { batch_id: string; student_id: string }[];
  const studentIds = [...new Set(memberRows.map((m) => m.student_id))];
  let withoutFace = 0;
  for (let i = 0; i < studentIds.length; i += 150) {
    const { data } = await db
      .from("students")
      .select("id, face_embeddings(count)")
      .in("id", studentIds.slice(i, i + 150))
      .eq("face_embeddings.source", "enrollment");
    withoutFace += ((data ?? []) as { face_embeddings: { count: number }[] }[]).filter((s) => !s.face_embeddings[0]?.count).length;
  }

  // ---- last 30 days: follow-ups and the grid ----
  const followUps: FollowUp[] = [];
  const grid: GridRow[] = [];
  const dates = Array.from({ length: GRID_DAYS }, (_, i) => addDays(from, i));
  if (report) {
    const marksOf = new Map<string, { date: string; mark: Mark }[]>();
    for (const reg of report.registers) {
      const cells: GridRow["cells"] = {};
      for (const row of reg.rows) {
        for (const d of reg.dates) {
          const mark = row.cells[d];
          if (mark === "unmarked") continue;
          const c = cells[d] ?? { attended: 0, marked: 0 };
          c.marked++;
          if (mark !== "absent") c.attended++;
          cells[d] = c;
          const list = marksOf.get(row.id) ?? marksOf.set(row.id, []).get(row.id)!;
          list.push({ date: d, mark });
        }
      }
      if (reg.dates.length) grid.push({ id: reg.batch.id, name: reg.batch.name, centre_id: view.find((b) => b.id === reg.batch.id)?.centre_id ?? null, cells });
    }
    for (const s of report.students) {
      const list = (marksOf.get(s.id) ?? []).sort((a, b) => a.date.localeCompare(b.date));
      let run = 0;
      for (let i = list.length - 1; i >= 0 && list[i].mark === "absent"; i--) run++;
      const low = s.pct !== null && s.held >= MIN_HELD && s.pct < LOW_PCT;
      if (run >= ABSENT_RUN || low) {
        followUps.push({ id: s.id, name: s.name, roll_no: s.roll_no, parent_phone: s.parent_phone, batches: s.batches, pct: s.pct, held: s.held, absentRun: run });
      }
    }
    followUps.sort((a, b) => b.absentRun - a.absentRun || (a.pct ?? 101) - (b.pct ?? 101) || a.name.localeCompare(b.name));
  }

  // ---- centres side by side (all centres view) ----
  const centreSummaries: CentreSummary[] = centre
    ? []
    : myCentres.map((c) => {
        const cb = view.filter((b) => b.centre_id === c.id);
        const cbIds = new Set(cb.map((b) => b.id));
        const ct = regularToday.filter((b) => b.centre_id === c.id);
        const g = grid.filter((r) => r.centre_id === c.id).flatMap((r) => Object.values(r.cells));
        return {
          id: c.id,
          name: c.name,
          students: new Set(memberRows.filter((m) => cbIds.has(m.batch_id)).map((m) => m.student_id)).size,
          classesToday: ct.filter((b) => b.state !== "off").length,
          todayAttended: ct.reduce((n, b) => n + b.present + b.late, 0),
          todayMarked: ct.reduce((n, b) => n + b.present + b.late + b.absent, 0),
          absentToday: ct.reduce((n, b) => n + b.absent, 0),
          monthAttended: g.reduce((n, x) => n + x.attended, 0),
          monthMarked: g.reduce((n, x) => n + x.marked, 0),
          noTeacher: cb.filter((b) => b.batch_teachers.length === 0).length,
        };
      });

  return {
    today,
    nowMin,
    weekday,
    centres: myCentres.map((c) => ({ id: c.id, name: c.name })),
    centre,
    viewIds,
    regularToday,
    dropInToday,
    batchCount: view.length,
    studentCount: studentIds.length,
    withoutFace,
    noTeacher: view.filter((b) => b.batch_teachers.length === 0).map((b) => ({ id: b.id, name: b.name })),
    failedMessages: (failedAlerts.count ?? 0) + (failedNotes.count ?? 0),
    followUps,
    grid: grid.sort((a, b) => a.name.localeCompare(b.name)),
    dates,
    centreSummaries,
  };
}

export type Dashboard = Awaited<ReturnType<typeof loadDashboard>>;

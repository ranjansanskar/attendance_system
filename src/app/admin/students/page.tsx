import Link from "next/link";
import { isAdminRole, isTopRole, requireStaff } from "@/lib/auth";
import { ui } from "@/components/ui";
import { StudentTable, type BatchOption } from "./student-table";
import { BulkPinPanel, SendLoginToAllPanel } from "./pin-panels";
import { createAdminClient } from "@/lib/supabase/admin";
import { listCentres } from "@/lib/centre";
import { StudentFilters } from "./student-filters";

type Row = {
  id: string;
  roll_no: string;
  name: string;
  parent_phone: string;
  checkin_method: "phone" | "kiosk";
  active: boolean;
  student_batches: { batches: { name: string } }[];
  face_embeddings: { count: number }[];
};

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; batch?: string; centre?: string; inactive?: string }>;
}) {
  const { q = "", batch = "", centre = "", inactive } = await searchParams;
  const { supabase, staff } = await requireStaff();

  // centre_id exists from migration 0010; without it, no centre filter.
  const [{ data: batchRows, error: batchErr }, centres] = await Promise.all([
    supabase.from("batches").select("id, name, centre_id").order("name"),
    listCentres(supabase),
  ]);
  const { data: plainBatches } = batchErr ? await supabase.from("batches").select("id, name").order("name") : { data: null };
  const batches = (batchErr ? (plainBatches ?? []).map((b) => ({ ...b, centre_id: null })) : (batchRows ?? [])) as {
    id: string;
    name: string;
    centre_id: string | null;
  }[];

  let query = supabase
    .from("students")
    .select("id, roll_no, name, parent_phone, checkin_method, active, student_batches(batches(name)), face_embeddings(count)")
    .eq("face_embeddings.source", "enrollment")
    .order("roll_no");
  if (!inactive) query = query.eq("active", true);
  const term = q.replace(/[,()%*]/g, " ").trim();
  if (term) query = query.or(`name.ilike.%${term}%,roll_no.ilike.%${term}%`);
  // Batch wins over centre (the batch picker only offers the chosen centre's batches anyway).
  const centreBatchIds = centre && !batch ? batches.filter((b) => b.centre_id === centre).map((b) => b.id) : null;
  if (batch || centreBatchIds) {
    const { data: ids } = await supabase
      .from("student_batches")
      .select("student_id")
      .in("batch_id", batch ? [batch] : centreBatchIds!.length ? centreBatchIds! : ["00000000-0000-0000-0000-000000000000"]);
    query = query.in("id", [...new Set((ids ?? []).map((r) => r.student_id))]);
  }
  const { data, error } = await query;
  const students = ((data ?? []) as unknown as Row[]).sort((a, b) =>
    a.roll_no.localeCompare(b.roll_no, undefined, { numeric: true }),
  );
  const isAdmin = isAdminRole(staff.role);
  const centreName = new Map((centres ?? []).map((c) => [c.id, c.name]));
  const batchOptions: BatchOption[] = batches.map((b) => ({ id: b.id, name: b.name, centre: b.centre_id ? (centreName.get(b.centre_id) ?? null) : null }));
  // Students not yet sent their login details on WhatsApp (0 before migration 0012 is run).
  const { count: loginCount, error: loginErr } = isAdmin
    ? await createAdminClient().from("students").select("id", { count: "exact", head: true }).eq("active", true).is("login_sent_at", null)
    : { count: 0, error: null };
  const loginWaiting = loginErr ? 0 : (loginCount ?? 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className={ui.h1}>Students</h1>
        {isAdmin && (
          <div className="ml-auto flex gap-2">
            <Link href="/admin/students/import" className={ui.buttonSecondary}>Import from Excel</Link>
            <Link href="/admin/students/new" className={ui.button}>+ Add student</Link>
          </div>
        )}
      </div>
      {isAdmin && (
        <p className={ui.muted}>Tick students to add them to a batch, move them between batches, or mark them inactive.</p>
      )}

      <StudentFilters
        key={`${q}|${batch}|${centre}|${inactive ?? ""}`}
        batches={batches}
        centres={centres}
        q={q}
        batch={batch}
        centre={centre}
        inactive={!!inactive}
      />

      <section className={ui.card}>
        {error && <p className={ui.error}>{error.message}</p>}
        <p className={`${ui.muted} mb-2`}>{students.length} student{students.length === 1 ? "" : "s"}</p>
        <StudentTable
          key={`${q}|${batch}|${centre}|${inactive ?? ""}`}
          rows={students.map((st) => ({
            id: st.id,
            roll_no: st.roll_no,
            name: st.name,
            parent_phone: st.parent_phone,
            checkin_method: st.checkin_method,
            active: st.active,
            batches: st.student_batches.map((sb) => sb.batches.name),
            faces: st.face_embeddings[0]?.count ?? 0,
          }))}
          batches={batchOptions}
          canEdit={isAdmin}
          canDelete={isTopRole(staff.role)}
          currentBatch={batch}
        />
      </section>

      {isAdmin && (
        <section className={ui.card}>
          <h2 className={`${ui.h2} mb-3`}>App PINs</h2>
          <BulkPinPanel />
          <div className="mt-5 border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <h3 className="mb-2 font-semibold text-zinc-900 dark:text-zinc-100">Login details on WhatsApp</h3>
            <SendLoginToAllPanel waiting={loginWaiting} />
          </div>
        </section>
      )}

      {isAdmin && (
        <section className={`${ui.card} flex flex-wrap items-center gap-4`}>
          <div className="min-w-60 flex-1">
            <h2 className={ui.h2}>Bulk import from Excel</h2>
            <p className={`${ui.muted} mt-1`}>
              Upload an Excel or CSV file, check every row before anything is saved, fix mistakes, then import.
            </p>
          </div>
          <Link href="/admin/students/import" className={ui.button}>Import students →</Link>
        </section>
      )}
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { todayIST } from "@/lib/time";
import { ui } from "@/components/ui";
import { BatchDefaultForm, BatchStudentFeesForm, type FeeRowValues } from "../../forms";
import { removeBatchDefault } from "../../actions";

export const metadata = { title: "Batch fees" };
export const dynamic = "force-dynamic";

export default async function BatchFeesPage({ params }: { params: Promise<{ batchId: string }> }) {
  const { batchId } = await params;
  const db = createAdminClient();
  const [{ data: batch }, { data: plan }, { data: members }, { data: fees }] = await Promise.all([
    db.from("batches").select("id, name").eq("id", batchId).maybeSingle(),
    db.from("fee_plans").select("monthly_amount, due_day, start_month, mode").eq("batch_id", batchId).maybeSingle(),
    db.from("student_batches").select("student_id, students!inner(id, name, roll_no, active)").eq("batch_id", batchId).eq("students.active", true),
    db.from("student_fees").select("student_id, monthly_amount, due_day, start_month, end_month, active").eq("batch_id", batchId),
  ]);
  if (!batch) notFound();
  const monthly = plan?.mode === "monthly" ? plan : null;
  const feeOf = new Map((fees ?? []).map((f) => [f.student_id, f]));
  const rows: FeeRowValues[] = ((members ?? []) as unknown as { student_id: string; students: { name: string; roll_no: string } }[])
    .map((m) => {
      const f = feeOf.get(m.student_id);
      return {
        student_id: m.student_id,
        name: m.students.name,
        roll_no: m.students.roll_no,
        fee: f ? { ...f, monthly_amount: Number(f.monthly_amount) } : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/fees/plans" className={ui.muted}>← Fee setup</Link>
        <h1 className={ui.h1}>{batch.name}</h1>
      </div>

      <section className={`${ui.card} space-y-3`}>
        <h2 className={ui.h2}>Default for new students</h2>
        <BatchDefaultForm batchId={batchId} initial={monthly ? { monthly_amount: Number(monthly.monthly_amount), due_day: monthly.due_day!, start_month: monthly.start_month! } : null} />
        {monthly && (
          <form action={removeBatchDefault.bind(null, batchId)}>
            <button className="text-sm text-red-600 underline dark:text-red-400">Remove default (students keep their own fees)</button>
          </form>
        )}
      </section>

      <section className={`${ui.card} space-y-3`}>
        <h2 className={ui.h2}>Each student&apos;s fee ({rows.length})</h2>
        {rows.length === 0 ? (
          <p className={ui.muted}>No active students in this batch.</p>
        ) : (
          <BatchStudentFeesForm
            batchId={batchId}
            rows={rows}
            fallback={{ due_day: monthly?.due_day ?? 10, start_month: monthly?.start_month ?? `${todayIST().slice(0, 7)}-01` }}
          />
        )}
      </section>
    </div>
  );
}

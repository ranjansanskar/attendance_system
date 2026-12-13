import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { monthLabel, rupees } from "@/lib/fees";
import { ui } from "@/components/ui";

export const metadata = { title: "Fee setup" };
export const dynamic = "force-dynamic";

export default async function FeeSetupPage() {
  const db = createAdminClient();
  const [{ data: batches }, { data: plans, error }, { data: members }, { data: fees }] = await Promise.all([
    db.from("batches").select("id, name, drop_in").eq("active", true).order("name"),
    db.from("fee_plans").select("batch_id, mode, monthly_amount, due_day, start_month"),
    db.from("student_batches").select("batch_id, student_id, students!inner(active)").eq("students.active", true),
    db.from("student_fees").select("batch_id, student_id, monthly_amount, active"),
  ]);
  if (error) return <p className={ui.error}>Run migrations 0017 and 0018 in Supabase first. ({error.message})</p>;

  const planOf = new Map((plans ?? []).filter((p) => p.mode === "monthly").map((p) => [p.batch_id as string, p]));
  const list = (batches ?? []).filter((b) => !b.drop_in || planOf.has(b.id));

  return (
    <div className="space-y-6">
      <div>
        <h1 className={ui.h1}>Fee setup</h1>
        <p className={ui.muted}>
          Every student has their own monthly fee and due day in each batch. A batch&apos;s default is given to students who join
          it; open a batch to change any student&apos;s fee.
        </p>
      </div>
      <div className={`${ui.card} overflow-x-auto`}>
        <table className={ui.table}>
          <thead>
            <tr>
              <th className={ui.th}>Batch</th>
              <th className={ui.th}>Default</th>
              <th className={ui.th}>Students with a fee</th>
              <th className={ui.th}>Fees range</th>
              <th className={ui.th}></th>
            </tr>
          </thead>
          <tbody>
            {list.map((b) => {
              const p = planOf.get(b.id);
              const inBatch = new Set((members ?? []).filter((m) => m.batch_id === b.id).map((m) => m.student_id));
              const own = (fees ?? []).filter((f) => f.batch_id === b.id && f.active && inBatch.has(f.student_id));
              const amounts = own.map((f) => Number(f.monthly_amount));
              const min = Math.min(...amounts);
              const max = Math.max(...amounts);
              return (
                <tr key={b.id}>
                  <td className={`${ui.td} font-semibold`}>{b.name}</td>
                  <td className={ui.td}>
                    {p ? (
                      <>
                        {rupees(p.monthly_amount)} / month on the {p.due_day}
                        <span className={`${ui.muted} block text-xs`}>from {monthLabel(String(p.start_month).slice(0, 7))}</span>
                      </>
                    ) : (
                      <span className={ui.muted}>—</span>
                    )}
                  </td>
                  <td className={ui.td}>
                    <span className={own.length < inBatch.size ? "font-semibold text-amber-700 dark:text-amber-400" : ""}>
                      {own.length} of {inBatch.size}
                    </span>
                  </td>
                  <td className={ui.td}>{amounts.length ? (min === max ? rupees(min) : `${rupees(min)} – ${rupees(max)}`) : "—"}</td>
                  <td className={ui.td}>
                    <Link href={`/admin/fees/plans/${b.id}`} className="font-semibold text-blue-700 underline dark:text-blue-300">
                      {p || own.length ? "Edit fees" : "Set fees"}
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

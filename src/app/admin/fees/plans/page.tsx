import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate } from "@/lib/time";
import { monthLabel, rupees, type FeePlan, type Installment } from "@/lib/fees";
import { ui } from "@/components/ui";
import { PlanForm, type PlanValues } from "../forms";
import { removeFeePlan } from "../actions";

export const metadata = { title: "Fee plans" };
export const dynamic = "force-dynamic";

export default async function FeePlansPage() {
  await requireAdmin();
  const db = createAdminClient();
  const [{ data: batches }, { data: plans, error }, { data: installments }, { data: members }, { data: overrides }] = await Promise.all([
    db.from("batches").select("id, name, drop_in").eq("active", true).order("name"),
    db.from("fee_plans").select("batch_id, mode, monthly_amount, due_day, start_month"),
    db.from("fee_installments").select("id, batch_id, label, amount, due_date").order("due_date"),
    db.from("student_batches").select("batch_id, students!inner(active)").eq("students.active", true),
    db.from("fee_overrides").select("batch_id"),
  ]);
  if (error) {
    return <p className={ui.error}>Run migration 0017_fees.sql in Supabase first. ({error.message})</p>;
  }

  const planOf = new Map(((plans ?? []) as FeePlan[]).map((p) => [p.batch_id, p]));
  const instOf = (id: string) => ((installments ?? []) as Installment[]).filter((i) => i.batch_id === id);
  const count = (list: { batch_id: string }[] | null, id: string) => (list ?? []).filter((m) => m.batch_id === id).length;
  const list = (batches ?? []).filter((b) => !b.drop_in || planOf.has(b.id));
  const withPlan = list.filter((b) => planOf.has(b.id)).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/fees" className={ui.muted}>← Fees</Link>
        <h1 className={ui.h1}>Fee plans</h1>
        <span className={ui.muted}>{withPlan} of {list.length} batches have a fee set</span>
      </div>
      <p className={ui.muted}>
        Set each batch&apos;s fee once; dues are created for every student in it. For a student who pays a different amount
        (discount, two batches together…) set a custom fee on their fees page.
      </p>

      <div className="space-y-3">
        {list.map((b) => {
          const plan = planOf.get(b.id) ?? null;
          const inst = instOf(b.id);
          const initial: PlanValues | null = plan
            ? { ...plan, installments: inst.map((i) => ({ id: i.id, label: i.label, amount: Number(i.amount), due_date: i.due_date })) }
            : null;
          const custom = count(overrides, b.id);
          return (
            <details key={b.id} className={`${ui.card} group`}>
              <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1">
                <span className="font-display font-bold text-zinc-900 dark:text-zinc-100">{b.name}</span>
                <span className={`${ui.muted} text-xs`}>{count(members, b.id)} students</span>
                <span className="text-sm">
                  {!plan ? (
                    <span className="font-semibold text-amber-700 dark:text-amber-400">No fee set</span>
                  ) : plan.mode === "monthly" ? (
                    <>
                      <b>{rupees(plan.monthly_amount ?? 0)}</b> / month, due on the {plan.due_day}
                      <span className={ui.muted}> · from {monthLabel(plan.start_month!.slice(0, 7))}</span>
                    </>
                  ) : (
                    <>
                      <b>{rupees(inst.reduce((s, i) => s + Number(i.amount), 0))}</b> in {inst.length} installment{inst.length === 1 ? "" : "s"}
                      <span className={ui.muted}> · {inst.map((i) => formatDate(i.due_date)).join(", ")}</span>
                    </>
                  )}
                  {custom > 0 && <span className={ui.muted}> · {custom} custom</span>}
                </span>
                <span className="ml-auto text-sm font-semibold text-blue-700 underline group-open:hidden dark:text-blue-300">{plan ? "Edit" : "Set fee"}</span>
              </summary>
              <div className="mt-4 space-y-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                <PlanForm batchId={b.id} initial={initial} />
                {plan && (
                  <form action={removeFeePlan.bind(null, b.id)}>
                    <button className="text-sm text-red-600 underline dark:text-red-400">
                      Remove fee plan (unpaid upcoming dues are removed; past dues and payments stay)
                    </button>
                  </form>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}

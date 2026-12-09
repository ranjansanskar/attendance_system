import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, todayIST } from "@/lib/time";
import { balanceOf, dueStatus, rupees, syncDues, type Due } from "@/lib/fees";
import { whatsappBlocked } from "@/lib/notifications";
import { chipBase, ui } from "@/components/ui";
import { ChargeForm, OverrideForm, PaymentForm, RemindButton } from "../../forms";
import { deleteCharge, deletePayment, setWaived } from "../../actions";
import { FEE_CHIP, FEE_LABEL, METHOD_LABEL } from "../../labels";

export const metadata = { title: "Student fees" };
export const dynamic = "force-dynamic";

type Payment = { id: string; due_id: string; amount: number; paid_on: string; method: string; reference: string | null; staff: { name: string } | null };

export default async function StudentFeesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireAdmin();
  const db = createAdminClient();
  const today = todayIST();

  const { data: student } = await db
    .from("students")
    .select("id, name, roll_no, parent_name, parent_phone, active, student_batches(batch_id, batches(id, name))")
    .eq("id", id)
    .maybeSingle();
  if (!student) notFound();
  const memberships = (student.student_batches ?? []) as unknown as { batch_id: string; batches: { id: string; name: string } }[];
  const batchIds = memberships.map((m) => m.batch_id);
  if (batchIds.length) await syncDues(db, { batchIds, today }).catch(() => 0);

  const [{ data: dueRows }, { data: plans }, { data: overrides }, blocked] = await Promise.all([
    db.from("fee_dues").select("id, student_id, batch_id, period_key, label, amount, due_date, paid_amount, waived, note").eq("student_id", id).order("due_date", { ascending: false }),
    batchIds.length ? db.from("fee_plans").select("batch_id, mode").in("batch_id", batchIds) : Promise.resolve({ data: [] }),
    db.from("fee_overrides").select("batch_id, amount, note").eq("student_id", id),
    whatsappBlocked(db),
  ]);
  const dues = ((dueRows ?? []) as Due[]).map((d) => ({ ...d, status: dueStatus(d, today), balance: balanceOf(d) }));
  const { data: payRows } = dues.length
    ? await db.from("fee_payments").select("id, due_id, amount, paid_on, method, reference, staff(name)").in("due_id", dues.map((d) => d.id)).order("paid_on")
    : { data: [] };
  const payments = (payRows ?? []) as unknown as Payment[];

  const outstanding = dues.reduce((s, d) => s + d.balance, 0);
  const overdue = dues.filter((d) => d.status === "overdue").reduce((s, d) => s + d.balance, 0);
  const paidTotal = payments.reduce((s, p) => s + Number(p.amount), 0);
  const toRemind = dues.filter((d) => d.status === "overdue" || d.status === "due_soon").map((d) => d.id);
  const planOf = new Map((plans ?? []).map((p) => [p.batch_id as string, p.mode as "monthly" | "installments"]));
  const overrideOf = new Map((overrides ?? []).map((o) => [o.batch_id as string, o]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/fees" className={ui.muted}>← Fees</Link>
        <h1 className={ui.h1}>
          {student.name} <span className={ui.muted}>#{student.roll_no}</span>
        </h1>
        {!student.active && <span className="rounded bg-zinc-200 px-2 py-0.5 text-xs dark:bg-zinc-800">Left</span>}
        <Link href={`/admin/students/${id}`} className="ml-auto text-sm underline">Student details</Link>
      </div>

      <section className={`${ui.card} flex flex-wrap items-center gap-x-8 gap-y-3`}>
        <Stat label="To pay now" value={rupees(overdue)} tone={overdue > 0 ? "text-red-700 dark:text-red-400" : ""} />
        <Stat label="Total still due" value={rupees(outstanding)} />
        <Stat label="Paid so far" value={rupees(paidTotal)} tone="text-green-700 dark:text-green-400" />
        <div className="text-sm">
          <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Parent</p>
          <p>{student.parent_name ?? "—"} · {student.parent_phone}</p>
        </div>
        <div className="ml-auto">
          {blocked ? (
            <p className="max-w-xs text-xs text-amber-800 dark:text-amber-300">{blocked.replace(", so no message was sent", "")}</p>
          ) : (
            <RemindButton dueIds={toRemind} label={toRemind.length ? "Send fee reminder on WhatsApp" : "Nothing due to remind"} secondary={false} />
          )}
        </div>
      </section>

      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-3`}>Fees</h2>
        {dues.length === 0 ? (
          <p className={ui.muted}>
            No fees yet. {batchIds.length && planOf.size < batchIds.length ? <>Some of this student&apos;s batches have no fee plan — <Link href="/admin/fees/plans" className="underline">set them</Link>.</> : null}
          </p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {dues.map((d) => {
              const pays = payments.filter((p) => p.due_id === d.id);
              const manual = d.period_key.startsWith("x:");
              return (
                <li key={d.id} className="py-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className={`${chipBase} ${FEE_CHIP[d.status]}`}>{FEE_LABEL[d.status]}</span>
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">{d.label}</span>
                    <span className={`${ui.muted} text-xs`}>due {formatDate(d.due_date)}</span>
                    <span className="ml-auto text-sm tabular-nums">
                      {rupees(d.amount)}
                      {d.balance > 0 && Number(d.paid_amount) > 0 && <span className={ui.muted}> · {rupees(d.balance)} left</span>}
                    </span>
                  </div>
                  {pays.length > 0 && (
                    <ul className="mt-1 ml-1 space-y-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                      {pays.map((p) => (
                        <li key={p.id} className="flex flex-wrap items-center gap-2">
                          <span>
                            ✓ {rupees(p.amount)} on {formatDate(p.paid_on)} · {METHOD_LABEL[p.method] ?? p.method}
                            {p.reference && ` · ${p.reference}`}
                            {p.staff && ` · by ${p.staff.name}`}
                          </span>
                          <form action={deletePayment.bind(null, p.id)}>
                            <button className="text-red-600 underline dark:text-red-400">Undo</button>
                          </form>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-1 flex flex-wrap items-start gap-4 text-sm">
                    {d.balance > 0 && (
                      <details className="w-full sm:w-auto sm:flex-1">
                        <summary className="cursor-pointer font-semibold text-blue-700 underline dark:text-blue-300">Record payment</summary>
                        <PaymentForm dueId={d.id} balance={d.balance} />
                      </details>
                    )}
                    {(d.balance > 0 || d.waived) && (
                      <form action={setWaived.bind(null, d.id, !d.waived)}>
                        <button className="text-zinc-600 underline dark:text-zinc-400">{d.waived ? "Undo waive" : "Waive"}</button>
                      </form>
                    )}
                    {manual && Number(d.paid_amount) === 0 && (
                      <form action={deleteCharge.bind(null, d.id)}>
                        <button className="text-red-600 underline dark:text-red-400">Delete</button>
                      </form>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {memberships.some((m) => planOf.has(m.batch_id)) && (
        <section className={`${ui.card} space-y-4`}>
          <div>
            <h2 className={ui.h2}>Custom fee</h2>
            <p className={ui.muted}>For a discount or a different amount in a batch. Otherwise the batch&apos;s fee applies.</p>
          </div>
          {memberships
            .filter((m) => planOf.has(m.batch_id))
            .map((m) => {
              const o = overrideOf.get(m.batch_id);
              return (
                <div key={m.batch_id} className="border-t border-zinc-100 pt-3 dark:border-zinc-800">
                  <p className="mb-2 font-semibold text-zinc-900 dark:text-zinc-100">{m.batches.name}</p>
                  <OverrideForm studentId={id} batchId={m.batch_id} amount={o ? Number(o.amount) : null} note={o?.note ?? null} mode={planOf.get(m.batch_id)!} />
                </div>
              );
            })}
        </section>
      )}

      <section className={`${ui.card} space-y-3`}>
        <h2 className={ui.h2}>Add a charge</h2>
        <p className={ui.muted}>One-off fees (admission, books, test series) or a month from before the plan started.</p>
        <ChargeForm studentId={id} batches={memberships.map((m) => m.batches)} />
      </section>
    </div>
  );
}

function Stat({ label, value, tone = "" }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">{label}</p>
      <p className={`font-display text-xl font-extrabold text-zinc-900 dark:text-zinc-100 ${tone}`}>{value}</p>
    </div>
  );
}

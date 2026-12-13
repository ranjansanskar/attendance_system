import Link from "next/link";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, todayIST } from "@/lib/time";
import { balanceOf, dueStatus, monthLabel, openOf, refreshFees, rupees, type Due } from "@/lib/fees";
import { loadCases, RECEIPT_SELECT, type ReceiptRow } from "@/lib/fee-report";
import { whatsappBlocked } from "@/lib/notifications";
import { chipBase, ui } from "@/components/ui";
import { ChargeForm, CloseCaseForm, FollowupForm, ReceivePaymentForm, RemindButton, StudentFeeForm } from "../../forms";
import { deleteCharge, deleteReceipt, setChequeStatus, setWaived } from "../../actions";
import { CLOSED_LABEL, FEE_CHIP, FEE_LABEL, FLAG_CHIP, FLAG_LABEL, METHOD_LABEL } from "../../labels";
import { Timeline } from "../../timeline";

export const metadata = { title: "Student fees" };
export const dynamic = "force-dynamic";

export default async function StudentFeesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = createAdminClient();
  const today = todayIST();

  const { data: student } = await db
    .from("students")
    .select("id, name, roll_no, parent_name, parent_phone, student_phone, active, student_batches(batch_id, batches(id, name))")
    .eq("id", id)
    .maybeSingle();
  if (!student) notFound();
  const memberships = (student.student_batches ?? []) as unknown as { batch_id: string; batches: { id: string; name: string } }[];
  const batchIds = memberships.map((m) => m.batch_id);
  try {
    await refreshFees(db, { studentIds: [id], batchIds: batchIds.length ? batchIds : undefined });
  } catch (e) {
    return <p className={ui.error}>Run migrations 0017 and 0018 in Supabase first. ({(e as Error).message})</p>;
  }

  const [{ data: dueRows }, { data: fees }, { data: defaults }, { data: receiptRows }, { data: accounts }, cases, blocked] = await Promise.all([
    db.from("fee_dues").select("id, student_id, batch_id, period_key, label, amount, due_date, paid_amount, pending_amount, waived, note").eq("student_id", id).order("due_date", { ascending: false }),
    db.from("student_fees").select("batch_id, monthly_amount, due_day, start_month, end_month, active, note, batches(name)").eq("student_id", id),
    batchIds.length ? db.from("fee_plans").select("batch_id, monthly_amount, due_day").in("batch_id", batchIds) : Promise.resolve({ data: [] }),
    db.from("fee_receipts").select(RECEIPT_SELECT).eq("student_id", id).order("paid_on", { ascending: false }).order("receipt_no", { ascending: false }),
    db.from("payment_accounts").select("id, name, kind").eq("active", true).order("name"),
    loadCases(db, { studentIds: [id], status: "all", today }),
    whatsappBlocked(db),
  ]);
  const dues = ((dueRows ?? []) as Due[]).map((d) => ({ ...d, status: dueStatus(d, today), balance: balanceOf(d), open: openOf(d) }));
  const receipts = (receiptRows ?? []) as unknown as ReceiptRow[];

  const overdue = dues.filter((d) => d.status === "overdue").reduce((s, d) => s + d.balance, 0);
  const outstanding = dues.reduce((s, d) => s + d.balance, 0);
  const pendingCheques = dues.reduce((s, d) => s + Number(d.pending_amount), 0);
  const received = receipts.filter((r) => r.cheque_status === null || r.cheque_status === "cleared").reduce((s, r) => s + Number(r.amount), 0);
  const toRemind = dues.filter((d) => (d.status === "overdue" || d.status === "due_soon") && d.open > 0).map((d) => d.id);
  const openCase = cases.find((c) => c.status === "open") ?? null;
  const pastCases = cases.filter((c) => c.status === "closed");

  type FeeRow = { batch_id: string; monthly_amount: number; due_day: number; start_month: string; end_month: string | null; active: boolean; note: string | null; batches: { name: string } };
  const feeOf = new Map(((fees ?? []) as unknown as FeeRow[]).map((f) => [f.batch_id, f]));
  const defaultOf = new Map((defaults ?? []).map((d) => [d.batch_id as string, d]));
  const feeBatches = [
    ...memberships.map((m) => ({ id: m.batch_id, name: m.batches.name, member: true })),
    ...[...feeOf.values()].filter((f) => !batchIds.includes(f.batch_id)).map((f) => ({ id: f.batch_id, name: f.batches.name, member: false })),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/fees" className={ui.muted}>← Dues</Link>
        <h1 className={ui.h1}>
          {student.name} <span className={ui.muted}>#{student.roll_no}</span>
        </h1>
        {!student.active && <span className="rounded bg-zinc-200 px-2 py-0.5 text-xs dark:bg-zinc-800">Left</span>}
        <Link href={`/admin/students/${id}`} className="ml-auto text-sm underline">Student details</Link>
      </div>

      <section className={`${ui.card} flex flex-wrap items-center gap-x-8 gap-y-3`}>
        <Stat label="Overdue" value={rupees(overdue)} tone={overdue > 0 ? "text-red-700 dark:text-red-400" : ""} />
        <Stat label="Total still due" value={rupees(outstanding)} />
        {pendingCheques > 0 && <Stat label="Cheques not cleared" value={rupees(pendingCheques)} tone="text-blue-700 dark:text-blue-300" />}
        <Stat label="Received so far" value={rupees(received)} tone="text-green-700 dark:text-green-400" />
        <div className="text-sm">
          <p className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">Parent</p>
          <a href={`tel:${student.parent_phone}`} className="font-semibold text-blue-700 underline dark:text-blue-300">
            📞 {student.parent_name ? `${student.parent_name} · ` : ""}{student.parent_phone}
          </a>
        </div>
        <div className="ml-auto">
          {blocked ? (
            <p className="max-w-xs text-xs text-amber-800 dark:text-amber-300">{blocked.replace(", so no message was sent", "")}</p>
          ) : (
            <RemindButton dueIds={toRemind} label={toRemind.length ? "Send fee reminder on WhatsApp" : "Nothing due to remind"} secondary={false} />
          )}
        </div>
      </section>

      {/* ---------- Follow-up ---------- */}
      <section className={`${ui.card} space-y-4`}>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className={ui.h2}>Follow-up</h2>
          {openCase ? (
            <>
              <span className={`${chipBase} ${FLAG_CHIP[openCase.flag]}`}>{FLAG_LABEL[openCase.flag]}</span>
              <span className={ui.muted}>
                Case open since {formatDate(openCase.opened_at)}
                {openCase.promise && ` · promised ${openCase.promise.amount ? rupees(openCase.promise.amount) : "payment"} by ${formatDate(openCase.promise.date)}`}
                {openCase.next && ` · next follow-up ${formatDate(openCase.next)}`}
              </span>
            </>
          ) : (
            <span className={ui.muted}>No open case. One opens by itself when a fee becomes overdue.</span>
          )}
        </div>
        {openCase ? (
          <>
            <FollowupForm studentId={id} />
            <div className="border-t border-zinc-100 pt-4 dark:border-zinc-800">
              <Timeline notes={openCase.notes} />
            </div>
            <details>
              <summary className="cursor-pointer text-sm text-zinc-600 underline dark:text-zinc-400">Close this case by hand…</summary>
              <div className="mt-3">
                <CloseCaseForm caseId={openCase.id} />
              </div>
            </details>
          </>
        ) : (
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-blue-700 underline dark:text-blue-300">Add a note anyway (opens a case)</summary>
            <div className="mt-3">
              <FollowupForm studentId={id} />
            </div>
          </details>
        )}
        {pastCases.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm text-zinc-600 underline dark:text-zinc-400">Past cases ({pastCases.length})</summary>
            <ul className="mt-3 space-y-4">
              {pastCases.map((c) => (
                <li key={c.id} className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800/50">
                  <p className="mb-2 text-sm font-semibold">
                    {formatDate(c.opened_at)} → {c.closed_at ? formatDate(c.closed_at) : "—"} · {c.closed_reason ? CLOSED_LABEL[c.closed_reason] : ""}
                    {c.open_amount ? <span className={ui.muted}> · {rupees(c.open_amount)} overdue when opened</span> : null}
                  </p>
                  <Timeline notes={c.notes} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      {/* ---------- Receive payment ---------- */}
      <section className={`${ui.card} space-y-3`}>
        <h2 className={ui.h2}>Receive payment</h2>
        {(accounts ?? []).length === 0 && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
            Add your bank accounts, UPI IDs and cash desks in <Link href="/admin/fees/accounts" className="font-semibold underline">Accounts &amp; settings</Link> to record where money went.
          </p>
        )}
        <ReceivePaymentForm
          studentId={id}
          accounts={(accounts ?? []) as { id: string; name: string; kind: string }[]}
          dues={dues
            .filter((d) => d.open > 0)
            .sort((a, b) => a.due_date.localeCompare(b.due_date))
            .map((d) => ({ id: d.id, label: d.label, due_date: d.due_date, open: d.open, overdue: d.status === "overdue", soon: d.status === "due_soon" }))}
        />
      </section>

      {/* ---------- Dues ---------- */}
      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-3`}>Fees</h2>
        {dues.length === 0 ? (
          <p className={ui.muted}>No fees yet. Set this student&apos;s monthly fee below.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {dues.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <span className={`${chipBase} ${FEE_CHIP[d.status]}`}>{FEE_LABEL[d.status]}</span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{d.label}</span>
                <span className={`${ui.muted} text-xs`}>due {formatDate(d.due_date)}</span>
                <span className="ml-auto text-sm tabular-nums">
                  {rupees(d.amount)}
                  {Number(d.paid_amount) > 0 && d.balance > 0 && <span className={ui.muted}> · {rupees(d.balance)} left</span>}
                </span>
                {(d.balance > 0 || d.waived) && (
                  <form action={setWaived.bind(null, d.id, !d.waived)}>
                    <button className="text-sm text-zinc-600 underline dark:text-zinc-400">{d.waived ? "Undo waive" : "Waive"}</button>
                  </form>
                )}
                {d.period_key.startsWith("x:") && Number(d.paid_amount) === 0 && Number(d.pending_amount) === 0 && (
                  <form action={deleteCharge.bind(null, d.id)}>
                    <button className="text-sm text-red-600 underline dark:text-red-400">Delete</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ---------- Receipts ---------- */}
      <section className={ui.card}>
        <h2 className={`${ui.h2} mb-3`}>Receipts</h2>
        {receipts.length === 0 ? (
          <p className={ui.muted}>Nothing received yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={ui.table}>
              <thead>
                <tr>
                  <th className={ui.th}>Receipt</th>
                  <th className={ui.th}>Date</th>
                  <th className={`${ui.th} text-right`}>Amount</th>
                  <th className={ui.th}>Mode / reference</th>
                  <th className={ui.th}>Into</th>
                  <th className={ui.th}>For</th>
                  <th className={ui.th}></th>
                </tr>
              </thead>
              <tbody>
                {receipts.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className={ui.td}>
                      #{r.receipt_no}
                      {r.staff && <span className={`${ui.muted} block text-xs`}>by {r.staff.name}</span>}
                    </td>
                    <td className={`${ui.td} whitespace-nowrap`}>{formatDate(r.paid_on)}</td>
                    <td className={`${ui.td} text-right font-semibold ${r.cheque_status === "bounced" ? "line-through opacity-60" : ""}`}>{rupees(r.amount)}</td>
                    <td className={ui.td}>
                      {METHOD_LABEL[r.method] ?? r.method}
                      {r.reference && <span className={`${ui.muted} block text-xs`}>{r.reference}</span>}
                      {r.method === "cheque" && (
                        <>
                          <span className={`${ui.muted} block text-xs`}>
                            {[r.cheque_bank, r.cheque_date && `dated ${formatDate(r.cheque_date)}`].filter(Boolean).join(" · ")}
                          </span>
                          <span
                            className={`${chipBase} mt-1 ${
                              r.cheque_status === "cleared" ? "bg-green-100 text-green-700" : r.cheque_status === "bounced" ? "bg-red-100 text-red-700" : "bg-blue-100 text-blue-800"
                            }`}
                          >
                            {r.cheque_status === "cleared" ? "✓ Cleared" : r.cheque_status === "bounced" ? "✕ Bounced" : "◷ Not cleared"}
                          </span>
                        </>
                      )}
                      {r.note && <span className={`${ui.muted} block text-xs`}>{r.note}</span>}
                    </td>
                    <td className={ui.td}>{r.payment_accounts?.name ?? "—"}</td>
                    <td className={`${ui.td} text-xs`}>
                      {r.fee_payments.map((p, i) => (
                        <span key={i} className="block">
                          {p.fee_dues?.label ?? "—"} · {rupees(p.amount)}
                        </span>
                      ))}
                    </td>
                    <td className={`${ui.td} text-sm whitespace-nowrap`}>
                      <div className="flex flex-col items-start gap-1">
                        {r.method === "cheque" && r.cheque_status !== "cleared" && (
                          <form action={setChequeStatus.bind(null, r.id, "cleared")}>
                            <button className="font-semibold text-green-700 underline dark:text-green-400">Mark cleared</button>
                          </form>
                        )}
                        {r.method === "cheque" && r.cheque_status !== "bounced" && (
                          <form action={setChequeStatus.bind(null, r.id, "bounced")}>
                            <button className="text-red-600 underline dark:text-red-400">Mark bounced</button>
                          </form>
                        )}
                        <details>
                          <summary className="cursor-pointer text-zinc-500 underline">Delete…</summary>
                          <form action={deleteReceipt.bind(null, r.id)} className="mt-1">
                            <button className={ui.buttonDanger}>Delete receipt #{r.receipt_no}</button>
                          </form>
                        </details>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ---------- Monthly fee per batch ---------- */}
      <section className={`${ui.card} space-y-4`}>
        <div>
          <h2 className={ui.h2}>Monthly fee in each batch</h2>
          <p className={ui.muted}>This student&apos;s own fee and due day. A change applies to unpaid dues from this month on.</p>
        </div>
        {feeBatches.length === 0 && <p className={ui.muted}>Not in any batch.</p>}
        {feeBatches.map((b) => {
          const f = feeOf.get(b.id);
          const def = defaultOf.get(b.id);
          return (
            <div key={b.id} className="border-t border-zinc-100 pt-3 dark:border-zinc-800">
              <p className="mb-2 font-semibold text-zinc-900 dark:text-zinc-100">
                {b.name}
                {!b.member && <span className={`${ui.muted} font-normal`}> · no longer in this batch (no new dues)</span>}
                {f && (
                  <span className={`${ui.muted} font-normal`}>
                    {" "}· {rupees(f.monthly_amount)} on the {f.due_day} from {monthLabel(f.start_month.slice(0, 7))}
                    {f.end_month && ` to ${monthLabel(f.end_month.slice(0, 7))}`}
                    {!f.active && " · stopped"}
                  </span>
                )}
              </p>
              <StudentFeeForm
                studentId={id}
                batchId={b.id}
                initial={f ? { ...f, monthly_amount: Number(f.monthly_amount) } : null}
                fallback={{ monthly_amount: def ? Number(def.monthly_amount) : null, due_day: def?.due_day ?? 10 }}
              />
            </div>
          );
        })}
      </section>

      <section className={`${ui.card} space-y-3`}>
        <h2 className={ui.h2}>Add a charge</h2>
        <p className={ui.muted}>One-off fees (admission, books, test series) or a month from before the fee started.</p>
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

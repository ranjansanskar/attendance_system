import { formatClockIST, formatDate } from "@/lib/time";
import { rupees } from "@/lib/fees";
import type { Note } from "@/lib/fee-report";
import { ui } from "@/components/ui";
import { NOTE_KIND_LABEL, OUTCOME_LABEL } from "./labels";

/** A case's history, oldest first: staff notes stand out, notes written by the app are quieter. */
export function Timeline({ notes }: { notes: Note[] }) {
  if (notes.length === 0) return <p className={ui.muted}>Nothing yet.</p>;
  return (
    <ol className="relative space-y-3 border-l-2 border-zinc-200 pl-4 dark:border-zinc-700">
      {notes.map((n) => {
        const staffNote = n.kind === "call" || n.kind === "whatsapp" || n.kind === "in_person";
        return (
          <li key={n.id} className="relative">
            <span
              aria-hidden="true"
              className={`absolute top-1.5 -left-[1.4rem] h-3 w-3 rounded-full border-2 border-white dark:border-zinc-900 ${
                n.kind === "payment" ? "bg-green-600" : staffNote ? "bg-blue-700" : n.kind === "reminder" ? "bg-amber-500" : "bg-zinc-400"
              }`}
            />
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {formatDate(n.created_at)} {formatClockIST(n.created_at)} · {NOTE_KIND_LABEL[n.kind]}
              {n.staff && ` · ${n.staff.name}`}
            </p>
            {staffNote ? (
              <div className="text-sm text-zinc-900 dark:text-zinc-100">
                <p>
                  {n.spoke_with && <span className="font-semibold">{n.spoke_with}: </span>}
                  {n.outcome && <span className="font-semibold">{OUTCOME_LABEL[n.outcome]}</span>}
                  {n.promised_date && (
                    <span>
                      {" "}— {n.promised_amount ? rupees(n.promised_amount) : "will pay"} by <b>{formatDate(n.promised_date)}</b>
                    </span>
                  )}
                </p>
                {n.remark && <p className="whitespace-pre-line">“{n.remark}”</p>}
                {n.next_followup_date && <p className={`${ui.muted} text-xs`}>Next follow-up {formatDate(n.next_followup_date)}</p>}
              </div>
            ) : (
              <p className="text-sm text-zinc-700 dark:text-zinc-300">{n.remark}</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

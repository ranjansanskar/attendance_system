"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ui } from "@/components/ui";
import { SearchSelect, type SelectOption } from "@/components/search-select";
import { DangerDelete } from "@/components/danger-delete";
import { deleteStudents } from "../delete-actions";
import { addStudentsToBatch, moveStudentsToBatch, removeStudentsFromBatch, setStudentsActive, type BulkResult } from "./bulk-actions";

export type StudentListRow = {
  id: string;
  roll_no: string;
  name: string;
  parent_phone: string;
  checkin_method: "phone" | "kiosk";
  active: boolean;
  batches: string[];
  faces: number;
};

export type BatchOption = { id: string; name: string; centre: string | null };

type Op = "add" | "remove" | "move" | "deactivate" | "activate" | "delete";

/**
 * The student list. Admins can tick students (or "select all" = everyone the filters show) and then add them to a
 * batch, take them out of one, move them between batches, or mark them inactive.
 */
export function StudentTable({
  rows,
  batches,
  canEdit,
  canDelete = false,
  currentBatch,
}: {
  /** Boss and director: may delete students permanently. */
  canDelete?: boolean;
  rows: StudentListRow[];
  batches: BatchOption[];
  canEdit: boolean;
  /** The batch the list is filtered by, used as the "from" batch when moving. */
  currentBatch: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [op, setOp] = useState<Op>("add");
  const [target, setTarget] = useState("");
  const [from, setFrom] = useState(currentBatch);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [pending, start] = useTransition();

  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someOn = selected.size > 0 && !allOn;
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const batchOptions: SelectOption[] = useMemo(() => {
    const centres = new Set(batches.map((b) => b.centre ?? "Other"));
    return batches.map((b) => ({ value: b.id, label: b.name, group: centres.size > 1 ? (b.centre ?? "Other") : null }));
  }, [batches]);
  const pickerClass = "min-h-10 w-56 rounded-xl bg-white px-3 text-sm text-zinc-900";

  const run = () => {
    const list = [...selected];
    start(async () => {
      let r: BulkResult;
      if (op === "add") r = await addStudentsToBatch(list, target);
      else if (op === "remove") r = await removeStudentsFromBatch(list, target);
      else if (op === "move") r = await moveStudentsToBatch(list, from, target);
      else r = await setStudentsActive(list, op === "activate");
      setResult(r);
      if (r.ok) {
        setSelected(new Set());
        router.refresh();
      }
    });
  };
  const needsBatch = op === "add" || op === "remove" || op === "move";
  const ready = selected.size > 0 && (!needsBatch || (target && (op !== "move" || from)));

  return (
    <>
      {result && (
        <p className={`${result.error ? ui.error : ui.success} mb-3`} role="status">
          {result.error ?? result.ok}
        </p>
      )}
      <div className="overflow-x-auto">
        <table className={ui.table}>
          <thead>
            <tr>
              {canEdit && (
                <th className={`${ui.th} w-10`}>
                  <input
                    type="checkbox"
                    aria-label={allOn ? "Unselect all" : `Select all ${rows.length} students shown`}
                    className="size-4 accent-blue-600"
                    checked={allOn}
                    ref={(el) => {
                      if (el) el.indeterminate = someOn;
                    }}
                    onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.id)))}
                  />
                </th>
              )}
              <th className={ui.th}>Roll no</th>
              <th className={ui.th}>Name</th>
              <th className={ui.th}>Batches</th>
              <th className={ui.th}>Parent WhatsApp</th>
              <th className={ui.th}>Check-in</th>
              <th className={ui.th}>Face</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const on = selected.has(s.id);
              return (
                <tr key={s.id} className={`${s.active ? "" : "opacity-50"} ${on ? "bg-blue-50 dark:bg-blue-950/40" : ""}`}>
                  {canEdit && (
                    <td className={ui.td}>
                      <input type="checkbox" aria-label={`Select ${s.name}`} className="size-4 accent-blue-600" checked={on} onChange={() => toggle(s.id)} />
                    </td>
                  )}
                  <td className={ui.td}>{s.roll_no}</td>
                  <td className={ui.td}>
                    <Link className="font-medium underline" href={`/admin/students/${s.id}`}>{s.name}</Link>
                  </td>
                  <td className={ui.td}>{s.batches.join(", ") || "—"}</td>
                  <td className={ui.td}>{s.parent_phone}</td>
                  <td className={ui.td}>{s.checkin_method === "kiosk" ? "Kiosk" : "Phone"}</td>
                  <td className={ui.td}>{s.faces ? `${s.faces} photos` : <span className="text-amber-600">Not registered</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {canEdit && selected.size > 0 && (
        <div className="sticky bottom-3 z-30 mt-4 flex flex-wrap items-center gap-2 rounded-2xl bg-blue-950 p-3 text-white shadow-[0_18px_40px_-12px_rgb(15_42_92/0.7)] dark:bg-blue-900">
          <span className="px-1 text-sm font-semibold">
            <span className="font-display text-lg tabular-nums">{selected.size}</span> selected
          </span>
          <div className="w-52">
            <SearchSelect
              aria-label="Action"
              className="min-h-10 w-full rounded-xl bg-white/10 px-3 text-sm font-semibold text-white"
              value={op}
              onChange={(v) => {
                setOp(v as Op);
                setResult(null);
              }}
              options={[
                { value: "add", label: "Add to batch" },
                { value: "remove", label: "Remove from batch" },
                { value: "move", label: "Move between batches" },
                { value: "deactivate", label: "Mark inactive (left)" },
                { value: "activate", label: "Mark active again" },
                ...(canDelete ? [{ value: "delete", label: "Delete permanently…" }] : []),
              ]}
              listClassName="bottom-full mb-1"
            />
          </div>
          {op === "move" && (
            <>
              <SearchSelect aria-label="From batch" className={pickerClass} value={from} onChange={setFrom} placeholder="From batch…" options={batchOptions} listClassName="bottom-full mb-1" />
              <span aria-hidden="true">→</span>
            </>
          )}
          {needsBatch && (
            <SearchSelect
              aria-label={op === "move" ? "To batch" : "Batch"}
              className={pickerClass}
              value={target}
              onChange={setTarget}
              placeholder={op === "move" ? "To batch…" : "Choose a batch…"}
              options={batchOptions}
              listClassName="bottom-full mb-1"
            />
          )}
          {op === "delete" ? (
            <DangerDelete
              label={`Delete ${selected.size}…`}
              title={`Delete ${selected.size} student${selected.size === 1 ? "" : "s"}?`}
              lose={[
                "The students, their logins (PINs and phones) and batch memberships",
                "All their attendance records, so past reports will no longer include them",
                "Their face photos, check-in selfies, alerts and WhatsApp history",
              ]}
              keep={["Tip: “Mark inactive (left)” hides students but keeps their history in reports"]}
              confirmWord="DELETE"
              action={(typed) => deleteStudents([...selected], typed)}
              onDone={() => setSelected(new Set())}
              buttonClassName="min-h-10 rounded-xl bg-red-600 px-4 text-sm font-bold text-white transition hover:bg-red-500"
            />
          ) : (
            <button
              type="button"
              disabled={!ready || pending}
              onClick={run}
              className="min-h-10 rounded-xl bg-amber-500 px-4 text-sm font-bold text-blue-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {pending ? "Working…" : "Apply"}
            </button>
          )}
          <button type="button" onClick={() => setSelected(new Set())} className="ml-auto min-h-10 px-2 text-sm font-semibold text-blue-100 underline">
            Clear selection
          </button>
        </div>
      )}
    </>
  );
}

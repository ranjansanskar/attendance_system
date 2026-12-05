"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { ui } from "@/components/ui";
import { addRollsToBatch, addStudentsToBatch, copyBatchStudents, removeStudentsFromBatch, type BulkResult } from "../../students/bulk-actions";
import { SearchSelect } from "@/components/search-select";

export type Member = { id: string; roll_no: string; name: string; checkin_method: string; active: boolean; today: { status: string; time: string | null } | null };
export type Candidate = { id: string; name: string; roll_no: string; batches: string };

const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const MAX_MATCHES = 8;

/** A batch's students, and (for admins) ways to add many at once and to remove them. */
export function BatchMembers({
  batchId,
  members,
  candidates,
  otherBatches,
  canEdit,
}: {
  batchId: string;
  members: Member[];
  candidates: Candidate[];
  otherBatches: { id: string; name: string }[];
  canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<BulkResult | null>(null);
  const [tab, setTab] = useState<"search" | "paste" | "copy">("search");
  const [query, setQuery] = useState("");
  const [rolls, setRolls] = useState("");
  const [source, setSource] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const inBatch = useMemo(() => new Set(members.map((m) => m.id)), [members]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/\s+/);
    const qc = clean(q);
    return candidates
      .filter((c) => !inBatch.has(c.id))
      .filter((c) => words.every((w) => c.name.toLowerCase().includes(w)) || (qc.length >= 2 && clean(c.roll_no).includes(qc)))
      .slice(0, MAX_MATCHES);
  }, [query, candidates, inBatch]);

  const act = (fn: () => Promise<BulkResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setResult(r);
      if (r.ok) {
        after?.();
        router.refresh();
      }
    });

  const allOn = members.length > 0 && members.every((m) => selected.has(m.id));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <section className={ui.card}>
      <h2 className={`${ui.h2} mb-3`}>Students ({members.length})</h2>

      {canEdit && (
        <div className="mb-5 rounded-xl bg-zinc-50 p-4 dark:bg-zinc-950">
          <div role="tablist" aria-label="Add students" className="mb-3 flex flex-wrap gap-1">
            {(
              [
                ["search", "Search & add"],
                ["paste", "Paste roll numbers"],
                ["copy", "Copy from another batch"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                role="tab"
                type="button"
                aria-selected={tab === k}
                onClick={() => {
                  setTab(k);
                  setResult(null);
                }}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                  tab === k ? "bg-blue-900 text-white dark:bg-blue-600" : "text-zinc-600 hover:bg-zinc-200 dark:text-zinc-300 dark:hover:bg-zinc-800"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "search" && (
            <div>
              <label className={ui.label} htmlFor="add-search">Find a student by name or roll number</label>
              <input id="add-search" type="search" autoComplete="off" className={ui.input} placeholder="e.g. Riya or RT.1201" value={query} onChange={(e) => setQuery(e.target.value)} />
              {query.trim() && (
                <ul className="mt-2 divide-y divide-zinc-200 rounded-xl bg-white dark:divide-zinc-800 dark:bg-zinc-900">
                  {matches.length === 0 ? (
                    <li className="px-3.5 py-2.5 text-sm text-zinc-500">No student outside this batch matches &ldquo;{query.trim()}&rdquo;.</li>
                  ) : (
                    matches.map((c) => (
                      <li key={c.id} className="flex items-center gap-3 px-3.5 py-2">
                        <span className="min-w-0 flex-1">
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">{c.name}</span>
                          <span className="ml-2 text-sm text-zinc-500">{c.roll_no}</span>
                          {c.batches && <span className="block truncate text-xs text-zinc-500">{c.batches}</span>}
                        </span>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => act(() => addStudentsToBatch([c.id], batchId))}
                          className="min-h-9 shrink-0 rounded-lg bg-blue-600 px-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
                        >
                          + Add
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>
          )}

          {tab === "paste" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                act(() => addRollsToBatch(batchId, rolls), () => setRolls(""));
              }}
            >
              <label className={ui.label} htmlFor="add-rolls">Roll numbers (copy a column from Excel and paste it here)</label>
              <textarea
                id="add-rolls"
                className={`${ui.input} h-32 font-mono text-sm`}
                placeholder={"RT.1201\nRT.1202\nRT.1203"}
                value={rolls}
                onChange={(e) => setRolls(e.target.value)}
              />
              <p className={`${ui.muted} mt-1 mb-2`}>One per line, or separated by commas. Dots, spaces and capitals don&apos;t matter.</p>
              <button className={ui.button} disabled={pending || !rolls.trim()}>{pending ? "Adding…" : "Add these students"}</button>
            </form>
          )}

          {tab === "copy" && (
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                act(() => copyBatchStudents(batchId, source));
              }}
            >
              <div className="min-w-60 flex-1">
                <label className={ui.label} htmlFor="copy-from">Add everyone from</label>
                <SearchSelect
                  id="copy-from"
                  value={source}
                  onChange={setSource}
                  placeholder="Choose a batch…"
                  options={otherBatches.map((b) => ({ value: b.id, label: b.name }))}
                />
              </div>
              <button className={ui.button} disabled={pending || !source}>{pending ? "Copying…" : "Copy students"}</button>
              <p className={`${ui.muted} w-full`}>They stay in their old batch too. Use the Students page to move students instead.</p>
            </form>
          )}

          {result && (
            <div className={`${result.error ? ui.error : ui.success} mt-3`} role="status">
              {result.error ?? result.ok}
              {result.notFound?.length ? (
                <span className="mt-1 block">
                  Not found ({result.notFound.length}): <span className="font-mono">{result.notFound.join(", ")}</span>
                </span>
              ) : null}
            </div>
          )}
        </div>
      )}

      {members.length === 0 ? (
        <p className={ui.muted}>No students in this batch yet.{canEdit ? " Add some above." : ""}</p>
      ) : (
        <>
          {canEdit && selected.size > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-3 rounded-xl bg-red-50 px-3.5 py-2.5 dark:bg-red-950/50">
              <span className="text-sm font-semibold text-red-800 dark:text-red-200">{selected.size} selected</span>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  if (confirm(`Remove ${selected.size} student${selected.size === 1 ? "" : "s"} from this batch? Their past attendance is kept.`))
                    act(() => removeStudentsFromBatch([...selected], batchId), () => setSelected(new Set()));
                }}
                className={ui.buttonDanger}
              >
                Remove from batch
              </button>
              <button type="button" onClick={() => setSelected(new Set())} className="text-sm underline">
                Cancel
              </button>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className={ui.table}>
              <thead>
                <tr>
                  {canEdit && (
                    <th className={`${ui.th} w-10`}>
                      <input
                        type="checkbox"
                        aria-label="Select all"
                        className="size-4 accent-blue-600"
                        checked={allOn}
                        onChange={() => setSelected(allOn ? new Set() : new Set(members.map((m) => m.id)))}
                      />
                    </th>
                  )}
                  <th className={ui.th}>Roll no</th>
                  <th className={ui.th}>Name</th>
                  <th className={ui.th}>Check-in</th>
                  <th className={ui.th}>Today</th>
                  {canEdit && <th className={`${ui.th} w-10`}><span className="sr-only">Remove</span></th>}
                </tr>
              </thead>
              <tbody>
                {members.map((s) => {
                  const color = s.today?.status === "absent" ? "text-red-600" : s.today?.status === "late" ? "text-amber-600" : "text-green-700";
                  return (
                    <tr key={s.id} className={`${s.active ? "" : "opacity-50"} ${selected.has(s.id) ? "bg-red-50/60 dark:bg-red-950/30" : ""}`}>
                      {canEdit && (
                        <td className={ui.td}>
                          <input type="checkbox" aria-label={`Select ${s.name}`} className="size-4 accent-blue-600" checked={selected.has(s.id)} onChange={() => toggle(s.id)} />
                        </td>
                      )}
                      <td className={ui.td}>{s.roll_no}</td>
                      <td className={ui.td}>
                        <Link className="underline" href={`/admin/students/${s.id}`}>{s.name}</Link>
                      </td>
                      <td className={ui.td}>{s.checkin_method === "kiosk" ? "Kiosk" : "Phone"}</td>
                      <td className={ui.td}>
                        {s.today ? (
                          <span className={color}>
                            {s.today.status}
                            {s.today.time ? ` · ${s.today.time}` : ""}
                          </span>
                        ) : (
                          <span className="text-zinc-400">—</span>
                        )}
                      </td>
                      {canEdit && (
                        <td className={ui.td}>
                          <button
                            type="button"
                            disabled={pending}
                            aria-label={`Remove ${s.name} from this batch`}
                            title="Remove from this batch"
                            onClick={() => {
                              if (confirm(`Remove ${s.name} from this batch? Their past attendance is kept.`)) act(() => removeStudentsFromBatch([s.id], batchId));
                            }}
                            className="flex size-8 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950"
                          >
                            ✕
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

"use client";

import Link from "next/link";
import { useMemo, useRef, useState, useTransition } from "react";
import { ui } from "@/components/ui";
import type { Issue, PreviewRow, RawRow } from "@/lib/student-import";
import { commitImport, previewImportFile, recheckImport, type CommitResult } from "../import-actions";

type BatchOpt = { id: string; name: string; centre: string | null };
type Filter = "all" | "error" | "new" | "update" | "same";

const STATUS: Record<PreviewRow["status"], { label: string; cls: string }> = {
  new: { label: "New", cls: "bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-200" },
  update: { label: "Update", cls: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200" },
  same: { label: "No change", cls: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300" },
  error: { label: "Problem", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200" },
};

const FIELD_LABEL: Record<Issue["field"], string> = {
  roll_no: "Roll no",
  name: "Name",
  parent_phone: "Parent phone",
  student_phone: "Student phone",
  checkin_method: "Check-in",
  batches: "Batch",
};

const toRaw = (r: PreviewRow): RawRow => ({
  line: r.line,
  roll_no: r.roll_no,
  name: r.name,
  parent_phone: r.parent_phone,
  parent_name: r.parent_name,
  student_phone: r.student_phone,
  checkin_method: r.checkin_method,
  batches: r.batches,
});

/** Upload → check every row (nothing saved) → fix → import. */
export function ImportWizard({ batches }: { batches: BatchOpt[] }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [rows, setRows] = useState<PreviewRow[]>([]);
  const [extra, setExtra] = useState("");
  const [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [done, setDone] = useState<Extract<CommitResult, { added: number }> | null>(null);
  const [pending, start] = useTransition();
  const fileInput = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => {
    const c = { new: 0, update: 0, same: 0, error: 0 };
    for (const r of rows) c[r.status]++;
    return c;
  }, [rows]);
  const suggestions = rows.flatMap((r) => r.issues.filter((i) => i.suggestion).map((i) => ({ line: r.line, ...i.suggestion! })));
  const shown = filter === "all" ? rows : rows.filter((r) => r.status === filter);
  const extraName = batches.find((b) => b.id === extra)?.name;

  const check = (file: File) => {
    setError("");
    setFileName(file.name);
    const fd = new FormData();
    fd.set("file", file);
    fd.set("extra_batch", extra);
    start(async () => {
      const res = await previewImportFile(fd);
      if ("error" in res) return setError(res.error);
      setRows(res.rows);
      setFilter(res.rows.some((r) => r.status === "error") ? "error" : "all");
      setStep(2);
    });
  };

  const recheck = (next: RawRow[], extraId = extra) =>
    start(async () => {
      const res = await recheckImport(next, extraId || null);
      if ("error" in res) return setError(res.error);
      setRows(res.rows);
      if (filter === "error" && !res.rows.some((r) => r.status === "error")) setFilter("all");
    });

  const edit = (line: number, change: Partial<RawRow>) => setRows((rs) => rs.map((r) => (r.line === line ? { ...r, ...change } : r)));
  const applySuggestion = (line: number | null, from: string, to: string) =>
    recheck(rows.map((r) => (line === null || r.line === line ? { ...toRaw(r), batches: r.batches.map((b) => (b === from ? to : b)) } : toRaw(r))));
  const dropBatch = (line: number, name: string) => recheck(rows.map((r) => (r.line === line ? { ...toRaw(r), batches: r.batches.filter((b) => b !== name) } : toRaw(r))));

  const commit = () =>
    start(async () => {
      const res = await commitImport(rows.map(toRaw), extra || null);
      if ("error" in res) return setError(res.error);
      setDone(res);
      setStep(3);
    });

  const downloadSkipped = (list: PreviewRow[]) => {
    const head = ["Roll no", "Name", "Parent phone", "Parent name", "Student phone", "Batch 1", "Batch 2", "Batch 3", "Check-in (phone/kiosk)", "Problem"];
    const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const lines = [head, ...list.map((r) => [r.roll_no, r.name, r.parent_phone, r.parent_name, r.student_phone, r.batches[0] ?? "", r.batches[1] ?? "", r.batches.slice(2).join("; "), r.checkin_method, r.issues.map((i) => i.message).join("; ")])];
    const blob = new Blob(["﻿" + lines.map((l) => l.map(esc).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "students-not-imported.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const reset = () => {
    setStep(1);
    setRows([]);
    setDone(null);
    setError("");
    setFileName("");
    if (fileInput.current) fileInput.current.value = "";
  };

  return (
    <div className="space-y-5">
      <ol className="flex flex-wrap items-center gap-2 text-sm font-semibold" aria-label="Steps">
        {["Upload", "Check & fix", "Done"].map((label, i) => {
          const n = (i + 1) as 1 | 2 | 3;
          const state = step === n ? "now" : step > n ? "done" : "later";
          return (
            <li key={label} className="flex items-center gap-2" aria-current={state === "now" ? "step" : undefined}>
              <span
                className={`flex size-7 items-center justify-center rounded-full text-xs ${
                  state === "now" ? "bg-blue-900 text-white dark:bg-blue-600" : state === "done" ? "bg-green-600 text-white" : "bg-zinc-200 text-zinc-500 dark:bg-zinc-800"
                }`}
              >
                {state === "done" ? "✓" : n}
              </span>
              <span className={state === "later" ? "text-zinc-400" : "text-zinc-900 dark:text-zinc-100"}>{label}</span>
              {n < 3 && <span className="mx-1 h-px w-8 bg-zinc-300 dark:bg-zinc-700" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>

      {error && <p className={ui.error} role="alert">{error}</p>}

      {step === 1 && (
        <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
          <section className={ui.card}>
            <h2 className={`${ui.h2} mb-3`}>1. Upload your file</h2>
            <label
              htmlFor="import-file"
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files[0];
                if (f) check(f);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
                dragging ? "border-blue-600 bg-blue-50 dark:bg-blue-950" : "border-zinc-300 hover:border-blue-500 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800/50"
              }`}
            >
              <span className="text-4xl" aria-hidden="true">📄</span>
              <span className="font-display mt-2 text-lg font-extrabold text-zinc-900 dark:text-zinc-100">
                {pending ? `Checking ${fileName}…` : "Drop the Excel file here, or tap to choose"}
              </span>
              <span className={`${ui.muted} mt-1`}>.xlsx or .csv · nothing is saved until you press Import</span>
              <input
                ref={fileInput}
                id="import-file"
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                className="sr-only"
                disabled={pending}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) check(f);
                }}
              />
            </label>
            <div className="mt-4">
              <label className={ui.label} htmlFor="extra-batch">Also add everyone in the file to a batch (optional)</label>
              <select id="extra-batch" className={ui.input} value={extra} onChange={(e) => setExtra(e.target.value)}>
                <option value="">No, use the batches in the file</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.centre ? ` · ${b.centre}` : ""}
                  </option>
                ))}
              </select>
              <p className={`${ui.muted} mt-1`}>Handy when the whole file is one batch: then the file doesn&apos;t need a batch column.</p>
            </div>
          </section>
          <section className={`${ui.card} space-y-3`}>
            <h2 className={ui.h2}>Don&apos;t have a file yet?</h2>
            <p className="text-sm text-zinc-700 dark:text-zinc-300">
              Download the template. Its batch columns are dropdowns of your real batches, so names can&apos;t be typed wrong.
            </p>
            <a href="/api/students/template" className={`${ui.buttonSecondary} w-full`}>⬇ Download Excel template</a>
            <ul className="list-disc space-y-1 pl-5 text-sm text-zinc-600 dark:text-zinc-400">
              <li>Required: Roll no, Name, Parent phone.</li>
              <li>Your own sheet works too, if it has those columns (e.g. &ldquo;Enrollment no&rdquo;, &ldquo;Father mobile&rdquo;).</li>
              <li>A roll number already in the app updates that student; blank cells keep what&apos;s saved.</li>
            </ul>
          </section>
        </div>
      )}

      {step === 2 && (
        <>
          <section className={`${ui.card} space-y-4`}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className={`${ui.h2} mr-2`}>
                2. Check {rows.length} row{rows.length === 1 ? "" : "s"} <span className="font-normal text-zinc-500">from {fileName}</span>
              </h2>
              <button type="button" onClick={reset} className="ml-auto text-sm font-semibold underline">Upload a different file</button>
            </div>
            <div role="tablist" aria-label="Show" className="flex flex-wrap gap-2">
              {(
                [
                  ["all", `All ${rows.length}`, "bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"],
                  ["error", `🔴 ${counts.error} problem${counts.error === 1 ? "" : "s"}`, STATUS.error.cls],
                  ["new", `🟢 ${counts.new} new`, STATUS.new.cls],
                  ["update", `🔵 ${counts.update} update${counts.update === 1 ? "" : "s"}`, STATUS.update.cls],
                  ["same", `${counts.same} unchanged`, STATUS.same.cls],
                ] as const
              ).map(([k, label, cls]) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={filter === k}
                  onClick={() => setFilter(k)}
                  className={`rounded-full px-3 py-1.5 text-sm font-semibold transition ${cls} ${filter === k ? "ring-2 ring-blue-700 ring-offset-1 dark:ring-blue-400 dark:ring-offset-zinc-900" : "opacity-80 hover:opacity-100"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {suggestions.length > 1 && (
              <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm dark:bg-amber-950/50">
                <span className="text-amber-900 dark:text-amber-100">{suggestions.length} batch names weren&apos;t found, but have a close match.</span>
                <button
                  type="button"
                  disabled={pending}
                  className="font-semibold text-amber-900 underline dark:text-amber-100"
                  onClick={() => {
                    const map = new Map(suggestions.map((s) => [s.from, s.to]));
                    recheck(rows.map((r) => ({ ...toRaw(r), batches: r.batches.map((b) => map.get(b) ?? b) })));
                  }}
                >
                  Use all suggestions
                </button>
              </div>
            )}
            {extraName && <p className={ui.muted}>Everyone will also be added to <b>{extraName}</b>.</p>}

            <div className="overflow-x-auto">
              <table className={ui.table}>
                <thead>
                  <tr>
                    <th className={ui.th}>Line</th>
                    <th className={ui.th}>Status</th>
                    <th className={ui.th}>Roll no</th>
                    <th className={ui.th}>Name</th>
                    <th className={ui.th}>Parent phone</th>
                    <th className={ui.th}>Batches</th>
                    <th className={`${ui.th} min-w-72`}>What happens</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.length === 0 && (
                    <tr>
                      <td className={ui.td} colSpan={7}>
                        <span className={ui.muted}>Nothing here.</span>
                      </td>
                    </tr>
                  )}
                  {shown.map((r) => {
                    const bad = new Set(r.issues.map((i) => i.field));
                    const editable = (f: "roll_no" | "name" | "parent_phone" | "student_phone") =>
                      bad.has(f) ? (
                        <input
                          aria-label={`${FIELD_LABEL[f]}, line ${r.line}`}
                          className="w-full min-w-28 rounded-lg border-[1.5px] border-red-400 bg-white px-2 py-1 text-sm dark:bg-zinc-900"
                          value={r[f]}
                          onChange={(e) => edit(r.line, { [f]: e.target.value })}
                          onBlur={() => recheck(rows.map(toRaw))}
                          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                        />
                      ) : (
                        r[f]
                      );
                    return (
                      <tr key={r.line} className={r.status === "error" ? "bg-red-50/50 dark:bg-red-950/20" : ""}>
                        <td className={`${ui.td} text-zinc-500 tabular-nums`}>{r.line}</td>
                        <td className={ui.td}>
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                        </td>
                        <td className={ui.td}>
                          {editable("roll_no")}
                          {r.existingRoll && <span className="block text-xs text-zinc-500">saved as {r.existingRoll}</span>}
                        </td>
                        <td className={ui.td}>{editable("name")}</td>
                        <td className={`${ui.td} whitespace-nowrap`}>{editable("parent_phone")}</td>
                        <td className={ui.td}>
                          {r.batches.length === 0 ? <span className="text-zinc-400">—</span> : r.batches.join(", ")}
                        </td>
                        <td className={`${ui.td} text-sm`}>
                          {r.issues.length > 0 && (
                            <ul className="space-y-1.5">
                              {r.issues.map((i, n) => (
                                <li key={n} className="text-red-700 dark:text-red-300">
                                  {i.message}.
                                  {i.suggestion && (
                                    <span className="ml-1 text-zinc-700 dark:text-zinc-300">
                                      Did you mean{" "}
                                      <button
                                        type="button"
                                        disabled={pending}
                                        onClick={() => applySuggestion(r.line, i.suggestion!.from, i.suggestion!.to)}
                                        className="rounded-md bg-blue-100 px-1.5 py-0.5 font-semibold text-blue-800 hover:bg-blue-200 dark:bg-blue-950 dark:text-blue-200"
                                      >
                                        {i.suggestion.to}
                                      </button>
                                      ?
                                    </span>
                                  )}
                                  {i.field === "batches" && (
                                    <button
                                      type="button"
                                      disabled={pending}
                                      onClick={() => dropBatch(r.line, i.message.match(/"(.*)"/)?.[1] ?? "")}
                                      className="ml-2 text-xs text-zinc-500 underline"
                                    >
                                      leave this batch out
                                    </button>
                                  )}
                                  {i.field === "checkin_method" && (
                                    <button
                                      type="button"
                                      disabled={pending}
                                      onClick={() => recheck(rows.map((x) => (x.line === r.line ? { ...toRaw(x), checkin_method: "phone" } : toRaw(x))))}
                                      className="ml-2 text-xs text-zinc-500 underline"
                                    >
                                      use phone
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                          {r.status === "new" && (
                            <span className="text-zinc-700 dark:text-zinc-300">
                              New student{r.addBatches.length ? ` in ${r.addBatches.join(", ")}` : ", no batch yet"}.
                            </span>
                          )}
                          {r.status === "update" && (
                            <ul className="space-y-0.5 text-zinc-700 dark:text-zinc-300">
                              {r.changes.map((c) => (
                                <li key={c}>{c}</li>
                              ))}
                              {r.addBatches.length > 0 && <li>Add to {r.addBatches.join(", ")}</li>}
                            </ul>
                          )}
                          {r.status === "same" && <span className="text-zinc-500">Already saved like this.</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <div className="sticky bottom-3 z-30 flex flex-wrap items-center gap-3 rounded-2xl bg-blue-950 p-4 text-white shadow-[0_18px_40px_-12px_rgb(15_42_92/0.7)] dark:bg-blue-900">
            <p className="flex-1 text-sm">
              <b className="font-display text-lg">{counts.new + counts.update}</b> will be saved ({counts.new} new, {counts.update} updated)
              {counts.error > 0 && <span className="text-amber-300"> · {counts.error} with problems will be skipped</span>}
              {counts.same > 0 && <span className="text-blue-200"> · {counts.same} unchanged</span>}
            </p>
            {counts.error > 0 && (
              <button type="button" onClick={() => downloadSkipped(rows.filter((r) => r.status === "error"))} className="text-sm font-semibold text-blue-100 underline">
                Download problem rows
              </button>
            )}
            <button
              type="button"
              disabled={pending || counts.new + counts.update === 0}
              onClick={commit}
              className="min-h-11 rounded-xl bg-amber-500 px-5 text-sm font-bold text-blue-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {pending ? "Working…" : `Import ${counts.new + counts.update} student${counts.new + counts.update === 1 ? "" : "s"}`}
            </button>
          </div>
        </>
      )}

      {step === 3 && done && (
        <section className={`${ui.card} space-y-4`}>
          <div className="flex flex-wrap items-center gap-4">
            <span className="stamp font-display inline-block rounded-lg border-[3px] border-green-600 px-3 py-1 text-xl font-extrabold tracking-wider text-green-700 uppercase dark:text-green-400">
              Imported ✓
            </span>
            <p className="text-lg text-zinc-800 dark:text-zinc-200">
              <b>{done.added}</b> added · <b>{done.updated}</b> updated
              {done.unchanged > 0 && <> · {done.unchanged} unchanged</>}
              {done.skipped.length > 0 && <span className="text-red-600"> · {done.skipped.length} skipped</span>}
            </p>
          </div>
          {done.loginMessages > 0 && (
            <p className={ui.success}>Login details are going out on WhatsApp to the new students ({done.loginMessages} messages, over the next few minutes).</p>
          )}
          {done.whatsappNote && <p className="rounded-xl bg-amber-100 px-3.5 py-2.5 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">{done.whatsappNote} Send them later from the Students page.</p>}
          {done.added > 0 && <p className={ui.muted}>New students log in with their roll number and the first 6 digits of the parent&apos;s phone as PIN.</p>}
          {done.skipped.length > 0 && (
            <div className={ui.error}>
              {done.skipped.length} row{done.skipped.length === 1 ? " was" : "s were"} not imported.{" "}
              <button type="button" onClick={() => downloadSkipped(done.skipped)} className="font-semibold underline">
                Download them
              </button>{" "}
              (opens in Excel, with the problem in the last column), fix, and import that file.
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/students" className={ui.button}>Go to Students</Link>
            <button type="button" onClick={reset} className={ui.buttonSecondary}>Import another file</button>
          </div>
        </section>
      )}
    </div>
  );
}

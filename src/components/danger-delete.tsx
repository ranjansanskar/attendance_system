"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ui } from "@/components/ui";

type Result = { ok?: string; error?: string };

/**
 * "Delete permanently" with a proper warning: lists what will be lost and asks the person to type a word
 * (the roll number, batch name or DELETE) before the button works.
 */
export function DangerDelete({
  label,
  title,
  lose,
  keep,
  confirmWord,
  confirmHint,
  action,
  redirectTo,
  onDone,
  buttonClassName = ui.buttonDanger,
}: {
  label: string;
  title: string;
  /** What will be deleted, one line each. */
  lose: string[];
  /** What stays (reassurance), one line each. */
  keep?: string[];
  confirmWord: string;
  confirmHint?: string;
  action: (typed: string) => Promise<Result>;
  redirectTo?: string;
  onDone?: () => void;
  buttonClassName?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const ready = norm(typed) === norm(confirmWord);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !pending && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, pending]);

  return (
    <>
      <button type="button" className={buttonClassName} onClick={() => { setOpen(true); setTyped(""); setError(""); }}>
        {label}
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="del-title">
          <button type="button" aria-label="Cancel" tabIndex={-1} className="absolute inset-0 bg-blue-950/50 backdrop-blur-[2px]" onClick={() => !pending && setOpen(false)} />
          <form
            className="relative w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl dark:bg-zinc-900"
            onSubmit={(e) => {
              e.preventDefault();
              if (!ready) return;
              start(async () => {
                const r = await action(typed);
                if (r.error) return setError(r.error);
                setOpen(false);
                onDone?.();
                if (redirectTo) router.push(redirectTo);
                else router.refresh();
              });
            }}
          >
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-xl dark:bg-red-950" aria-hidden="true">⚠️</span>
              <div>
                <h2 id="del-title" className="font-display text-xl font-extrabold text-zinc-900 dark:text-zinc-100">{title}</h2>
                <p className="mt-0.5 text-sm font-semibold text-red-700 dark:text-red-300">This can&apos;t be undone.</p>
              </div>
            </div>
            <div className="text-sm">
              <p className="font-semibold text-zinc-800 dark:text-zinc-200">Will be deleted:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-zinc-700 dark:text-zinc-300">
                {lose.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
              {keep && keep.length > 0 && (
                <>
                  <p className="mt-3 font-semibold text-zinc-800 dark:text-zinc-200">Stays:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5 text-zinc-700 dark:text-zinc-300">
                    {keep.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <div>
              <label className={ui.label} htmlFor="del-confirm">
                Type <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-red-700 dark:bg-zinc-800 dark:text-red-300">{confirmWord}</span> to confirm
              </label>
              <input
                ref={input}
                id="del-confirm"
                autoComplete="off"
                spellCheck={false}
                className={ui.input}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={confirmHint}
              />
            </div>
            {error && <p className={ui.error}>{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className={ui.buttonSecondary} disabled={pending} onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button className="inline-flex min-h-11 items-center justify-center rounded-xl bg-red-600 px-5 text-sm font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40" disabled={!ready || pending}>
                {pending ? "Deleting…" : "Delete permanently"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

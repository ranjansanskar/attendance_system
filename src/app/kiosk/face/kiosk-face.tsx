"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { SelfieCheck, type SelfieResult } from "@/components/face/selfie-check";
import { loadHuman } from "@/components/face/human";
import { Logo } from "@/components/logo";

/** batchId: the batch the name was tapped under, so overlapping batches mark the right one. */
type Student = {
  id: string;
  name: string;
  roll_no: string;
  faceRegistered: boolean;
  marked: string | null;
  batchId?: string;
  /** Added by a teacher as a guest (additional class) for today. */
  guest?: boolean;
};
type Batch = { id: string; name: string; start_time: string; cancelled: boolean; students: Student[] };

type Phase =
  | { kind: "list" }
  | { kind: "face"; student: Student }
  | { kind: "saving"; student: Student }
  | { kind: "done"; student: Student; status: "present" | "late"; alreadyMarked: boolean }
  | { kind: "error"; student: Student; message: string; canRetry: boolean };

const RESET_AFTER_MS = 4000;

function hhmm(t: string) {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}

/**
 * Check-in for students without a smartphone, on an institute phone/tablet at the entrance:
 * tap your name → look at the camera → blink. The face must match the tapped name.
 */
export function KioskFace() {
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [loadError, setLoadError] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "list" });
  const [search, setSearch] = useState("");
  const [onlyMine, setOnlyMine] = useState(false); // opened with a teacher's login: their batches only

  const loadRoster = useCallback(async () => {
    try {
      const res = await fetch("/api/kiosk/roster", { cache: "no-store" });
      if (res.status === 401) return setLoadError("Kiosk is logged out. Ask the office to log in again.");
      const data = await res.json();
      setBatches(data.batches);
      setOnlyMine(!!data.onlyMine);
      setLoadError("");
    } catch {
      setLoadError("No internet connection. Retrying…");
    }
  }, []);

  // Refresh the name list every 30 s while it's showing (new batch opening, check-ins from phones).
  useEffect(() => {
    if (phase.kind !== "list") return;
    loadRoster();
    const id = setInterval(loadRoster, 30_000);
    return () => clearInterval(id);
  }, [phase.kind, loadRoster]);

  // Load face models once, up front, so each check-in starts instantly.
  useEffect(() => {
    loadHuman().catch(() => {});
  }, []);

  // Keep the screen on.
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    const request = () =>
      navigator.wakeLock
        ?.request("screen")
        .then((l) => (lock = l))
        .catch(() => {});
    request();
    const onVisible = () => document.visibilityState === "visible" && request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release().catch(() => {});
    };
  }, []);

  // Go back to the name list automatically after a result.
  useEffect(() => {
    if (phase.kind !== "done" && phase.kind !== "error") return;
    const id = setTimeout(() => {
      setSearch("");
      setPhase({ kind: "list" });
    }, phase.kind === "done" ? RESET_AFTER_MS : 10_000);
    return () => clearTimeout(id);
  }, [phase]);

  const onFace = useCallback(
    async (r: SelfieResult) => {
      if (phase.kind !== "face") return;
      const student = phase.student;
      setPhase({ kind: "saving", student });
      try {
        const res = await fetch("/api/kiosk/checkin", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ student_id: student.id, batch_id: student.batchId ?? null, face: r }),
        });
        const data = await res.json();
        if (data.ok) {
          setPhase({ kind: "done", student, status: data.status, alreadyMarked: data.alreadyMarked });
          navigator.vibrate?.(200);
        } else {
          setPhase({ kind: "error", student, message: data.error, canRetry: !!data.retryFace });
        }
      } catch {
        setPhase({ kind: "error", student, message: "No internet connection. Try again.", canRetry: true });
      }
    },
    [phase],
  );

  const onFaceError = useCallback(
    (message: string) => {
      if (phase.kind === "face") setPhase({ kind: "error", student: phase.student, message, canRetry: true });
    },
    [phase],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (batches ?? []).map((b) => ({
      ...b,
      students: q ? b.students.filter((s) => s.name.toLowerCase().includes(q) || s.roll_no.toLowerCase().includes(q)) : b.students,
    }));
  }, [batches, search]);

  return (
    <main className="bg-notebook min-h-dvh py-4 pr-4 pl-12 text-zinc-900 sm:p-6 sm:pl-20">
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <Logo width={150} />
            <h1 className="font-display text-2xl font-extrabold tracking-tight">No phone? Check in here</h1>
          </div>
          <div className="flex gap-2 text-sm">
            <button
              onClick={() => document.documentElement.requestFullscreen?.().catch(() => {})}
              className="min-h-11 rounded-xl border-[1.5px] border-zinc-300 bg-white px-3.5 font-semibold text-zinc-700"
            >
              Full screen
            </button>
            <a href="/kiosk" className="flex min-h-11 items-center rounded-xl border-[1.5px] border-zinc-300 bg-white px-3.5 font-semibold text-zinc-700">
              QR kiosk
            </a>
          </div>
        </header>

        {phase.kind === "list" && (
          <>
            {loadError && <p className="rounded-lg bg-red-50 p-3 text-red-700">{loadError}</p>}
            {batches === null && !loadError && <p className="text-zinc-500">Loading…</p>}
            {batches?.length === 0 && (
              <p className="rounded-xl bg-zinc-50 p-8 text-center text-lg text-zinc-600">
                {onlyMine ? "None of your batches is open for check-in right now." : "No batch is open for check-in right now."} Check-in opens 15
                minutes before class.
              </p>
            )}
            {batches && batches.length > 0 && (
              <>
                {onlyMine && <p className="text-sm text-zinc-500">Showing your batches only (opened with your teacher login).</p>}
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search your name"
                  className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-lg outline-none focus:border-blue-600"
                />
                <p className="text-zinc-600">Tap your name:</p>
                {filtered.map((b) => (
                  <section key={b.id} className="space-y-2">
                    <h2 className="font-semibold text-zinc-700">
                      {b.name} · {hhmm(b.start_time)}
                      {b.cancelled && <span className="ml-2 text-red-600">(cancelled today)</span>}
                    </h2>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {b.students.map((s) => {
                        const done = s.marked === "present" || s.marked === "late";
                        return (
                          <button
                            key={s.id}
                            disabled={done || b.cancelled || !s.faceRegistered}
                            onClick={() => setPhase({ kind: "face", student: { ...s, batchId: b.id } })}
                            className="rounded-xl border-2 border-zinc-200 bg-white px-3 py-4 text-left text-lg font-semibold enabled:hover:border-blue-500 enabled:active:bg-blue-50 disabled:bg-zinc-50 disabled:text-zinc-400"
                          >
                            {s.name}
                            <span className="block text-xs font-normal text-zinc-500">
                              {done ? "✓ Checked in" : !s.faceRegistered ? "Face not registered: ask teacher" : s.roll_no}
                            {s.guest && <span className="ml-1 font-semibold text-amber-700">· Guest</span>}
                            </span>
                          </button>
                        );
                      })}
                      {b.students.length === 0 && <p className="text-zinc-500">No match.</p>}
                    </div>
                  </section>
                ))}
              </>
            )}
          </>
        )}

        {phase.kind === "face" && (
          <div className="mx-auto max-w-md space-y-3">
            <p className="text-center text-xl">
              Hi <b>{phase.student.name.split(" ")[0]}</b>, look at the camera and blink once
            </p>
            <SelfieCheck key={phase.student.id} onDone={onFace} onError={onFaceError} />
            <button onClick={() => setPhase({ kind: "list" })} className="w-full py-2 text-zinc-500 underline">
              Not you? Go back
            </button>
          </div>
        )}

        {phase.kind === "saving" && (
          <div className="py-20 text-center">
            <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
            <p className="text-lg">Checking…</p>
          </div>
        )}

        {phase.kind === "done" && (
          <div className="py-16 text-center">
            <div
              className={`mx-auto mb-4 flex h-24 w-24 items-center justify-center rounded-full text-5xl text-white ${
                phase.status === "late" ? "bg-amber-500" : "bg-green-600"
              }`}
            >
              ✓
            </div>
            <p className="text-3xl font-semibold">{phase.student.name}</p>
            <p className="mt-2 text-xl text-zinc-600">
              {phase.alreadyMarked ? "Already checked in" : phase.status === "late" ? "Marked late" : "Checked in"}
            </p>
          </div>
        )}

        {phase.kind === "error" && (
          <div className="space-y-5 py-12 text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-red-100 text-4xl text-red-600">!</div>
            <p className="text-xl">{phase.message}</p>
            <div className="flex justify-center gap-3">
              {phase.canRetry && (
                <button
                  onClick={() => setPhase({ kind: "face", student: phase.student })}
                  className="rounded-xl bg-blue-900 px-6 py-3 text-lg font-semibold text-white"
                >
                  Try again
                </button>
              )}
              <button onClick={() => setPhase({ kind: "list" })} className="rounded-xl border-[1.5px] border-zinc-300 bg-white px-6 py-3 text-lg font-semibold">
                Back to names
              </button>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

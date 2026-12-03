"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { ui } from "@/components/ui";
import { SelfieCheck, type SelfieResult } from "@/components/face/selfie-check";
import { loadHuman } from "@/components/face/human";

type Phase =
  | { kind: "scanning" }
  | { kind: "locating" }
  | { kind: "submitting" }
  | { kind: "selfie"; ticket: string; batchName: string }
  /** Scanned another batch's QR without being added as a guest: ask before sending it for approval. */
  | { kind: "confirmGuest"; ticket: string; batchName: string; needsFace: boolean }
  | {
      kind: "done";
      status: "present" | "late";
      batchName: string;
      time: string;
      alreadyMarked: boolean;
      streak: number | null;
      faceChecked: boolean;
      faceNotRegistered: boolean;
      /** null = own batch; approved = additional class counted; pending = waiting for a teacher; rejected = not counted. */
      guest: "approved" | "pending" | "rejected" | null;
    }
  | { kind: "error"; message: string; retryTicket?: string };

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 401) {
    window.location.href = "/s/login";
    return new Promise<never>(() => {});
  }
  return res.json();
}

/** Pulls the token out of a scanned QR: either our check-in URL (…/s/scan?t=…) or a bare token. */
function tokenFrom(text: string): string | null {
  try {
    const url = new URL(text);
    return url.pathname === "/s/scan" ? url.searchParams.get("t") : null;
  } catch {
    return /^[0-9a-z]+\.(?:[0-9a-f-]{36}\.)?[\w-]{22}$/.test(text) ? text : null;
  }
}

function getLocation(): Promise<GeolocationPosition | null> {
  return new Promise((resolve) => {
    if (!("geolocation" in navigator)) return resolve(null);
    navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 0,
    });
  });
}

export function Scanner({ initialToken }: { initialToken: string | null }) {
  const [phase, setPhase] = useState<Phase>({ kind: initialToken ? "locating" : "scanning" });
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const busy = useRef(false);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  // Step 2: finish with (or without) the selfie.
  const complete = useCallback(async (ticket: string, face?: SelfieResult) => {
    setPhase({ kind: "submitting" });
    try {
      const data = await post("/api/checkin/complete", { ticket, face });
      if (data.ok) {
        setPhase({
          kind: "done",
          status: data.status,
          batchName: data.batchName,
          time: new Date(data.checkedInAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }),
          alreadyMarked: data.alreadyMarked,
          streak: typeof data.streak === "number" ? data.streak : null,
          faceChecked: !!data.faceChecked,
          faceNotRegistered: !!data.faceNotRegistered,
          guest: data.guest ?? null,
        });
        navigator.vibrate?.(200);
      } else if (data.retryFace) {
        setPhase({ kind: "error", message: data.error, retryTicket: ticket });
      } else {
        setPhase({ kind: "error", message: data.error ?? "Check-in failed." });
      }
    } catch {
      setPhase({ kind: "error", message: "No internet connection. Try again.", retryTicket: ticket });
    }
  }, []);

  // Step 1: QR code + location → ticket.
  const submit = useCallback(
    async (token: string) => {
      if (busy.current) return;
      busy.current = true;
      stopCamera();
      setPhase({ kind: "locating" });
      const pos = await getLocation();
      setPhase({ kind: "submitting" });
      try {
        const data = await post("/api/checkin/start", {
          token,
          lat: pos?.coords.latitude ?? null,
          lng: pos?.coords.longitude ?? null,
          accuracy: pos?.coords.accuracy ?? null,
        });
        if (!data.ok) return setPhase({ kind: "error", message: data.error ?? "Check-in failed." });
        if (data.guest === "pending") {
          setPhase({ kind: "confirmGuest", ticket: data.ticket, batchName: data.batchName, needsFace: !!data.needsFace });
        } else if (data.needsFace) setPhase({ kind: "selfie", ticket: data.ticket, batchName: data.batchName });
        else await complete(data.ticket);
      } catch {
        setPhase({ kind: "error", message: "No internet connection. Try again." });
      }
    },
    [stopCamera, complete],
  );

  const onSelfie = useCallback(
    (r: SelfieResult) => {
      if (phase.kind === "selfie") complete(phase.ticket, r);
    },
    [phase, complete],
  );
  const onSelfieError = useCallback(
    (message: string) => {
      if (phase.kind === "selfie") setPhase({ kind: "error", message, retryTicket: phase.ticket });
    },
    [phase],
  );

  // Start downloading the face models while the student scans the QR.
  useEffect(() => {
    loadHuman().catch(() => {});
  }, []);

  // Opened from a QR link (phone camera app): submit straight away.
  useEffect(() => {
    if (initialToken) submit(initialToken);
  }, [initialToken, submit]);

  // Camera + QR decoding loop.
  useEffect(() => {
    if (phase.kind !== "scanning") return;
    let raf = 0;
    let last = 0;
    let cancelled = false;

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        streamRef.current = stream;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();

        const tick = (ts: number) => {
          if (cancelled) return;
          raf = requestAnimationFrame(tick);
          if (ts - last < 150 || video.readyState < 2) return;
          last = ts;
          const canvas = canvasRef.current!;
          const w = 480;
          const h = Math.round((video.videoHeight / video.videoWidth) * w) || 360;
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
          ctx.drawImage(video, 0, 0, w, h);
          const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" });
          const token = code && tokenFrom(code.data);
          if (token) {
            cancelAnimationFrame(raf);
            submit(token);
          }
        };
        raf = requestAnimationFrame(tick);
      } catch {
        setPhase({
          kind: "error",
          message: "Camera access is needed to scan. Allow camera for this site in your browser settings, then try again.",
        });
      }
    })();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stopCamera();
    };
  }, [phase.kind, stopCamera, submit]);

  const retry = () => {
    busy.current = false;
    // Drop a stale ?t= so a retry scans a fresh code.
    window.history.replaceState(null, "", "/s/scan");
    setPhase({ kind: "scanning" });
  };

  return (
    <main className="space-y-5">
      <div className="flex items-center justify-between">
        <Link
          href="/s"
          aria-label="Back"
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-white text-zinc-900 shadow-[0_0_0_1px_rgb(15_42_92/0.1)] dark:bg-zinc-900 dark:text-zinc-100"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </Link>
        <h1 className={ui.h2}>Check in</h1>
        <span className="w-11" />
      </div>

      {phase.kind === "scanning" && (
        <>
          <div className="relative overflow-hidden rounded-3xl bg-blue-950">
            <video ref={videoRef} playsInline muted className="aspect-[3/4] w-full object-cover" />
            <div className="pointer-events-none absolute inset-[15%]" aria-hidden="true">
              <span className="absolute top-0 left-0 h-10 w-10 rounded-tl-xl border-t-4 border-l-4 border-amber-500" />
              <span className="absolute top-0 right-0 h-10 w-10 rounded-tr-xl border-t-4 border-r-4 border-amber-500" />
              <span className="absolute bottom-0 left-0 h-10 w-10 rounded-bl-xl border-b-4 border-l-4 border-amber-500" />
              <span className="absolute right-0 bottom-0 h-10 w-10 rounded-br-xl border-r-4 border-b-4 border-amber-500" />
            </div>
          </div>
          <p className={`${ui.muted} text-center`}>Point your camera at the QR code on the entrance screen.</p>
        </>
      )}
      <canvas ref={canvasRef} className="hidden" />

      {(phase.kind === "locating" || phase.kind === "submitting") && (
        <div className={`${ui.card} py-12 text-center`}>
          <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <p className="text-zinc-700 dark:text-zinc-300">
            {phase.kind === "locating" ? "Checking your location…" : "Marking attendance…"}
          </p>
          {phase.kind === "locating" && <p className={`${ui.muted} mt-2`}>Allow location access if asked.</p>}
        </div>
      )}

      {phase.kind === "confirmGuest" && (
        <div className={`${ui.card} space-y-4 p-6`}>
          <p className="text-xs font-bold tracking-widest text-amber-700 uppercase dark:text-amber-300">Not your batch</p>
          <h2 className="font-display text-2xl leading-tight font-extrabold text-zinc-900 dark:text-zinc-100">
            Attend {phase.batchName} as a guest?
          </h2>
          <p className="text-zinc-700 dark:text-zinc-300">
            This QR code is for <b>{phase.batchName}</b>, which isn&apos;t your batch, and no teacher has added you as a
            guest today.
          </p>
          <ul className="space-y-1.5 text-sm text-zinc-700 dark:text-zinc-300">
            <li>• A teacher of this batch has to <b>approve</b> it before it shows on your record.</li>
            <li>• It counts as an <b>additional class</b>. It doesn&apos;t replace your own class: if you miss that, you&apos;re still marked absent.</li>
          </ul>
          <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
            Came for your own class? Go back, tap <b>your batch</b> on the kiosk screen and scan again.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              onClick={() =>
                phase.needsFace
                  ? setPhase({ kind: "selfie", ticket: phase.ticket, batchName: phase.batchName })
                  : complete(phase.ticket)
              }
              className={`${ui.button} flex-1 py-3`}
            >
              Check in as a guest
            </button>
            <button onClick={retry} className={`${ui.buttonSecondary} flex-1 py-3`}>
              Go back
            </button>
          </div>
        </div>
      )}

      {phase.kind === "selfie" && (
        <>
          <p className="text-center text-zinc-700 dark:text-zinc-300">
            QR ✓ Location ✓{phase.batchName ? ` · ${phase.batchName}` : ""}
            <br />
            <span className="font-medium">Last step: selfie</span>
          </p>
          <SelfieCheck key={phase.ticket} onDone={onSelfie} onError={onSelfieError} />
        </>
      )}

      {phase.kind === "done" && (
        <div className="bg-sunrise overflow-hidden rounded-3xl px-6 pt-12 pb-8 text-center shadow-[0_0_0_1px_rgb(15_42_92/0.08)]">
          <div className="relative mx-auto mb-8 flex h-36 w-36 items-center justify-center rounded-full bg-white shadow-[0_20px_40px_-18px_rgb(15_42_92/0.45)] dark:bg-zinc-900">
            <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={phase.status === "late" ? "text-amber-600" : "text-green-600"}>
              {phase.status === "late" ? (
                <>
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </>
              ) : (
                <path d="M5 12l5 5L20 7" />
              )}
            </svg>
            <span
              aria-hidden="true"
              className={`stamp font-display absolute -right-10 -bottom-2 rounded-lg border-4 border-double bg-amber-50/90 px-3 py-1 text-2xl font-extrabold tracking-[0.12em] ${
                phase.guest === "pending" || phase.guest === "rejected"
                  ? "border-zinc-500 text-zinc-600"
                  : phase.status === "late"
                    ? "border-amber-600 text-amber-600"
                    : "border-red-600 text-red-600"
              }`}
            >
              {phase.guest === "pending" ? "PENDING" : phase.guest === "rejected" ? "NOT COUNTED" : phase.guest ? "GUEST" : phase.status === "late" ? "LATE" : "PRESENT"}
            </span>
          </div>
          <p className="font-display text-3xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
            {phase.guest === "pending"
              ? "Sent for approval"
              : phase.guest === "rejected"
                ? "Not approved"
                : phase.alreadyMarked
                  ? "Already marked"
                  : phase.guest
                    ? "You're in as a guest"
                    : phase.status === "late"
                      ? "Marked late"
                      : "You're in!"}
          </p>
          <p className="mt-2 text-zinc-600 dark:text-zinc-300">
            {phase.batchName} · <span className="font-semibold text-zinc-900 dark:text-zinc-100">{phase.time}</span>
          </p>
          {phase.guest && (
            <p className="mx-auto mt-4 max-w-sm text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
              {phase.guest === "pending"
                ? "A teacher of this batch will check it. Once approved, it shows on your record as an additional class."
                : phase.guest === "rejected"
                  ? "A teacher didn't approve this guest check-in, so it isn't on your record."
                  : "This counts as an additional class. Your own classes still need their own check-in."}
            </p>
          )}
          <div className="mt-5 flex flex-col items-center gap-2">
            {!phase.alreadyMarked && (
              <p className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1.5 text-sm font-semibold text-green-700 shadow-[0_0_0_1px_rgb(15_42_92/0.08)] dark:bg-zinc-900 dark:text-green-400">
                ✓ {phase.faceChecked ? "QR, location and face matched" : "QR and location matched"}
              </p>
            )}
            {!phase.guest && phase.streak !== null && phase.streak >= 2 && (
              <p className="inline-flex items-center gap-2 rounded-full bg-amber-100 px-3 py-1.5 text-sm font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                {phase.streak} classes in a row
              </p>
            )}
          </div>
          {phase.faceNotRegistered && (
            <div
              role="note"
              className="mt-6 flex items-start gap-3 rounded-2xl bg-white p-4 text-left shadow-[0_0_0_1.5px_rgb(250_141_3/0.6)] dark:bg-zinc-900"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mt-0.5 shrink-0 text-amber-600">
                <path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3" />
                <circle cx="12" cy="11" r="3" />
                <path d="M8 17c1-1.6 2.4-2.4 4-2.4s3 .8 4 2.4" />
              </svg>
              <div>
                <p className="font-bold text-zinc-900 dark:text-zinc-100">Your face isn&apos;t registered yet</p>
                <p className="mt-1 text-sm leading-relaxed text-zinc-700 dark:text-zinc-300">
                  {phase.guest === "pending" ? "" : "Your attendance is marked. "}Register it from your home screen
                  (&ldquo;Register your face&rdquo;); a teacher checks the photos. You can also ask at the office.
                </p>
              </div>
            </div>
          )}
          <Link href="/s" className={`${ui.button} mt-8 w-full py-3.5 text-base`}>Done</Link>
        </div>
      )}

      {phase.kind === "error" && (
        <div className={`${ui.card} space-y-4 py-8 text-center`}>
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-red-100 text-3xl text-red-600 dark:bg-red-950">
            !
          </div>
          <p className="text-zinc-800 dark:text-zinc-200">{phase.message}</p>
          <div className="flex flex-wrap justify-center gap-3">
            {phase.retryTicket && (
              <button
                onClick={() => setPhase({ kind: "selfie", ticket: phase.retryTicket!, batchName: "" })}
                className={ui.button}
              >
                Try selfie again
              </button>
            )}
            <button onClick={retry} className={phase.retryTicket ? ui.buttonSecondary : ui.button}>
              Scan QR again
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

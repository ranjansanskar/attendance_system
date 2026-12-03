"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { SelfieCheck, type SelfieResult } from "@/components/face/selfie-check";
import { ui } from "@/components/ui";
import { submitFaceRequest } from "./actions";

/** Same as SELF_PHOTOS in actions.ts. */
const PROMPTS = ["Look straight at the camera", "Turn your head slightly to the left", "Turn your head slightly to the right"];

type Shot = { embedding: number[]; selfie: string };
type Stage = { kind: "intro" } | { kind: "capture" } | { kind: "review" } | { kind: "sending" } | { kind: "sent" } | { kind: "error"; message: string };

/** Student takes 3 blink-checked photos of themselves and sends them for a teacher to review. */
export function RegisterFace() {
  const [stage, setStage] = useState<Stage>({ kind: "intro" });
  const [shots, setShots] = useState<Shot[]>([]);
  const step = shots.length;

  const onDone = useCallback((r: SelfieResult) => {
    setShots((s) => {
      const next = [...s, { embedding: r.embedding, selfie: r.selfie }];
      if (next.length >= PROMPTS.length) setStage({ kind: "review" });
      return next;
    });
    navigator.vibrate?.(80);
  }, []);
  const onError = useCallback((message: string) => setStage({ kind: "error", message }), []);

  const restart = () => {
    setShots([]);
    setStage({ kind: "capture" });
  };

  async function send() {
    setStage({ kind: "sending" });
    try {
      const res = await submitFaceRequest(shots);
      setStage(res.ok ? { kind: "sent" } : { kind: "error", message: res.error });
    } catch {
      setStage({ kind: "error", message: "No internet connection. Try again." });
    }
  }

  if (stage.kind === "intro") {
    return (
      <div className="space-y-4">
        <ol className="space-y-2 text-zinc-700 dark:text-zinc-300">
          <li>1. Take 3 photos of <b>yourself</b>: straight, a little left, a little right. Blink once for each.</li>
          <li>2. Use good light, no mask or cap. Glasses are fine if you always wear them.</li>
          <li>3. A teacher checks the photos. Once approved, check-in uses your face.</li>
        </ol>
        <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200">
          Only register your own face. Registering someone else is treated as cheating.
        </p>
        <button onClick={() => setStage({ kind: "capture" })} className={`${ui.button} w-full py-3.5 text-base`}>
          Start
        </button>
      </div>
    );
  }

  if (stage.kind === "capture") {
    return (
      <div className="space-y-3">
        <p className="text-center text-lg font-semibold text-zinc-900 dark:text-zinc-100">
          Photo {step + 1} of {PROMPTS.length}: {PROMPTS[step]}
        </p>
        <SelfieCheck key={step} onDone={onDone} onError={onError} />
        <Thumbs shots={shots} />
      </div>
    );
  }

  if (stage.kind === "review" || stage.kind === "sending") {
    return (
      <div className="space-y-4">
        <p className="text-zinc-700 dark:text-zinc-300">Check the photos are clear and show only your face.</p>
        <Thumbs shots={shots} big />
        <button onClick={send} disabled={stage.kind === "sending"} className={`${ui.button} w-full py-3.5 text-base`}>
          {stage.kind === "sending" ? "Sending…" : "Send for review"}
        </button>
        <button onClick={restart} disabled={stage.kind === "sending"} className={`${ui.buttonSecondary} w-full`}>
          Retake photos
        </button>
      </div>
    );
  }

  if (stage.kind === "sent") {
    return (
      <div className="space-y-4 text-center">
        <p className="font-display text-2xl font-extrabold text-zinc-900 dark:text-zinc-100">Sent for review</p>
        <p className="text-zinc-700 dark:text-zinc-300">
          A teacher will check your photos. Until then, check in as usual. You&apos;ll see the result on your home screen.
        </p>
        <Link href="/s" className={`${ui.button} w-full py-3.5 text-base`}>Done</Link>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-center">
      <p className={ui.error}>{stage.message}</p>
      <button onClick={restart} className={`${ui.button} w-full py-3.5 text-base`}>Try again</button>
      <Link href="/s" className={`${ui.buttonSecondary} w-full`}>Back to home</Link>
    </div>
  );
}

function Thumbs({ shots, big = false }: { shots: Shot[]; big?: boolean }) {
  if (shots.length === 0) return null;
  return (
    <div className="flex justify-center gap-2">
      {shots.map((s, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={i}
          src={s.selfie}
          alt={`Photo ${i + 1}`}
          className={`${big ? "h-28 w-24" : "h-16 w-14"} -scale-x-100 rounded-xl object-cover shadow-[0_0_0_1px_rgb(15_42_92/0.12)]`}
        />
      ))}
    </div>
  );
}

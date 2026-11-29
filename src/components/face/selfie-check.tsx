"use client";

import { useEffect, useRef, useState } from "react";
import { BlinkDetector, checkFace, eyeOpenness, loadHuman, snapshot, startCamera } from "./human";
import { ui } from "@/components/ui";

export type SelfieResult = { embedding: number[]; selfie: string; blink: true; real: number | null; live: number | null };

const TIMEOUT_MS = 25_000;

/**
 * Front camera → find one face → ask for a blink → capture the face embedding + a small selfie.
 * Everything runs on the phone; only the embedding (1024 numbers) and a ~30 KB JPEG are sent.
 */
export function SelfieCheck({
  onDone,
  onError,
}: {
  onDone: (r: SelfieResult) => void;
  onError: (message: string) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState("Loading face check…");
  const [stage, setStage] = useState<"loading" | "find" | "blink" | "capturing">("loading");
  const done = useRef(false);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let cancelled = false;

    (async () => {
      const slow = setTimeout(() => !cancelled && setStatus("Loading face check… (first time takes longer)"), 3000);
      let human;
      try {
        human = await loadHuman();
      } catch {
        clearTimeout(slow);
        if (!cancelled) onError("Face check couldn't start on this phone. Ask the teacher to mark you.");
        return;
      }
      clearTimeout(slow);
      if (cancelled) return;

      try {
        stream = await startCamera(videoRef.current!, "user");
      } catch {
        if (!cancelled) onError("Camera access is needed for the selfie. Allow the camera for this site and try again.");
        return;
      }
      if (cancelled) return stream.getTracks().forEach((t) => t.stop());

      const blink = new BlinkDetector();
      const started = Date.now();
      setStage("find");

      while (!cancelled && !done.current) {
        if (Date.now() - started > TIMEOUT_MS) {
          onError(
            blink.blinked
              ? "Couldn't get a clear picture. Hold the phone steady in good light and try again."
              : "We couldn't see you blink. Try again: look at the screen and blink once, slowly.",
          );
          break;
        }
        const video = videoRef.current;
        if (!video || video.readyState < 2) {
          await new Promise((r) => setTimeout(r, 100));
          continue;
        }
        const res = await human.detect(video);
        if (cancelled) break;
        const check = checkFace(res.face, video.videoWidth);
        if (!check.ok) {
          setStage("find");
          setStatus(check.hint);
          continue;
        }

        const blinked = blink.feed(eyeOpenness(check.face));
        if (!blinked) {
          setStage("blink");
          setStatus("Now blink once");
          continue;
        }

        // Blink seen: capture once the eyes are open again and an embedding is available.
        const emb = check.face.embedding;
        const open = eyeOpenness(check.face);
        if (emb && emb.length === 1024 && open != null && open > 0.2) {
          setStage("capturing");
          setStatus("Got it ✓");
          done.current = true;
          const selfie = snapshot(video);
          onDone({
            embedding: Array.from(emb),
            selfie,
            blink: true,
            real: check.face.real ?? null,
            live: check.face.live ?? null,
          });
        }
      }
    })();

    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onDone, onError]);

  const ring =
    stage === "capturing" ? "border-green-500" : stage === "blink" ? "border-blue-500" : "border-white/70";

  return (
    <div className="space-y-4">
      <div className="relative overflow-hidden rounded-2xl bg-black">
        <video ref={videoRef} playsInline muted className="aspect-[3/4] w-full -scale-x-100 object-cover" />
        <div className={`pointer-events-none absolute inset-x-[15%] inset-y-[12%] rounded-[50%] border-4 ${ring}`} />
        <p className="absolute inset-x-0 bottom-0 bg-black/60 py-3 text-center text-lg font-medium text-white">{status}</p>
      </div>
      <p className={`${ui.muted} text-center`}>
        Hold the phone at face level. Remove mask or anything covering your face.
      </p>
    </div>
  );
}

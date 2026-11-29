"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { checkFace, loadHuman, snapshot, startCamera, type FaceResult } from "./human";
import { ui } from "@/components/ui";
import { enrollFace } from "@/app/admin/students/face-actions";
import { bestSimilarity } from "@/lib/face-similarity";

const PROMPTS = [
  "Look straight at the camera",
  "Turn your head slightly to the left",
  "Turn your head slightly to the right",
  "Look straight (with glasses on, if you wear them)",
  "Look straight, chin slightly down",
];
const RECOMMENDED = 5;

/** Admin captures 3–5 photos of a student; each becomes a stored face embedding. */
export function FaceEnroll({
  studentId,
  initialCount,
  enrolled,
  threshold,
}: {
  studentId: string;
  initialCount: number;
  /** This student's saved embeddings, for the live match readout. */
  enrolled: number[][];
  threshold: number;
}) {
  const router = useRouter();
  const videoRef = useRef<HTMLVideoElement>(null);
  const goodFace = useRef<FaceResult | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [hint, setHint] = useState("Loading face models…");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [count, setCount] = useState(initialCount);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string; canForce?: boolean } | null>(null);
  const pending = useRef<{ embedding: number[]; photo: string } | null>(null);
  const saved = useRef<number[][]>(enrolled);
  const [match, setMatch] = useState<number | null>(null);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let cancelled = false;
    (async () => {
      let human;
      try {
        human = await loadHuman();
        stream = await startCamera(videoRef.current!, facing);
      } catch {
        if (!cancelled) setHint("Camera or face models unavailable. Allow camera access and reload.");
        return;
      }
      if (cancelled) return stream.getTracks().forEach((t) => t.stop());
      while (!cancelled) {
        const video = videoRef.current;
        if (!video || video.readyState < 2) {
          await new Promise((r) => setTimeout(r, 100));
          continue;
        }
        const res = await human.detect(video);
        if (cancelled) break;
        const check = checkFace(res.face, video.videoWidth);
        if (check.ok && check.face.embedding?.length === 1024) {
          goodFace.current = check.face;
          setMatch(saved.current.length ? bestSimilarity(check.face.embedding, saved.current) : null);
          setReady(true);
          setHint("Face found ✓");
        } else {
          goodFace.current = null;
          setMatch(null);
          setReady(false);
          setHint(check.ok ? "Hold still…" : check.hint);
        }
      }
    })();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [facing]);

  async function save(embedding: number[], photo: string, force = false) {
    setSaving(true);
    setMessage(null);
    const result = await enrollFace(studentId, embedding, photo, force);
    setSaving(false);
    if (result.ok) {
      pending.current = null;
      saved.current = [...saved.current, embedding];
      setCount(result.count);
      setMessage({ kind: "ok", text: `Photo ${result.count} saved.` });
      router.refresh();
    } else {
      pending.current = result.canForce ? { embedding, photo } : null;
      setMessage({ kind: "error", text: result.error, canForce: result.canForce });
    }
  }

  function capture() {
    const face = goodFace.current;
    const video = videoRef.current;
    if (!face?.embedding || !video) return;
    save(Array.from(face.embedding), snapshot(video));
  }

  return (
    <div className="space-y-4">
      <div className="relative mx-auto max-w-md overflow-hidden rounded-2xl bg-black">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`aspect-[4/3] w-full object-cover ${facing === "user" ? "-scale-x-100" : ""}`}
        />
        <p
          className={`absolute inset-x-0 bottom-0 py-2 text-center font-medium text-white ${ready ? "bg-green-700/80" : "bg-black/60"}`}
        >
          {hint}
        </p>
      </div>

      {match !== null && (
        <p className={`text-center text-sm ${match >= threshold ? "text-green-700" : "text-red-600"}`}>
          Live match with this student&apos;s saved photos: <b>{Math.round(match * 100)}%</b> (check-in needs{" "}
          {Math.round(threshold * 100)}%). Point the camera at someone else to see that it drops.
        </p>
      )}

      <p className="text-center text-lg font-medium text-zinc-900 dark:text-zinc-100">
        {count < RECOMMENDED ? `Photo ${count + 1}: ${PROMPTS[count % PROMPTS.length]}` : `${count} photos saved. That's enough.`}
      </p>

      <div className="flex flex-wrap justify-center gap-3">
        <button onClick={capture} disabled={!ready || saving} className={`${ui.button} px-8 py-3 text-base`}>
          {saving ? "Saving…" : "Capture photo"}
        </button>
        <button onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))} className={ui.buttonSecondary}>
          Switch camera
        </button>
      </div>

      {message && (
        <div className={message.kind === "ok" ? ui.success : ui.error}>
          {message.text}
          {message.canForce && pending.current && (
            <button
              className="ml-2 underline"
              onClick={() => pending.current && save(pending.current.embedding, pending.current.photo, true)}
            >
              Save anyway
            </button>
          )}
        </div>
      )}
      <p className={`${ui.muted} text-center`}>
        Take photos where the kiosk will be, in normal lighting. {RECOMMENDED} photos recommended (minimum 3).
      </p>
    </div>
  );
}

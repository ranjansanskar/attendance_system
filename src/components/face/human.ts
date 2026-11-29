"use client";

import type { Config, FaceResult, Human } from "@vladmandic/human";

/**
 * Face AI running in the browser (Human.js + TensorFlow.js on WebGL).
 * Models (~10 MB) are served from /models/human and cached by the browser after the first load.
 */
const CONFIG: Partial<Config> = {
  modelBasePath: "/models/human/",
  backend: "webgl",
  debug: false,
  warmup: "none",
  cacheSensitivity: 0, // analyse every frame: needed to catch a blink
  filter: { enabled: true, equalization: true }, // evens out poor lighting
  face: {
    enabled: true,
    detector: { rotation: false, maxDetected: 2, minConfidence: 0.5, return: false },
    mesh: { enabled: true },
    iris: { enabled: false },
    attention: { enabled: false },
    description: { enabled: true }, // 1024-number face embedding
    emotion: { enabled: false },
    antispoof: { enabled: true },
    liveness: { enabled: true },
    gear: { enabled: false },
  },
  body: { enabled: false },
  hand: { enabled: false },
  object: { enabled: false },
  gesture: { enabled: false },
  segmentation: { enabled: false },
} as Partial<Config>;

let instance: Promise<Human> | null = null;

export function loadHuman(): Promise<Human> {
  if (!instance) {
    instance = (async () => {
      const { Human } = await import("human-browser");
      const human = new Human(CONFIG);
      await human.load();
      return human;
    })();
    instance.catch(() => {
      instance = null;
    });
  }
  return instance;
}

export type { FaceResult };

/**
 * How open the eyes are: lid gap ÷ eye height, averaged over both eyes (same landmarks Human.js uses
 * for its blink gesture). Open eyes ≈ 0.3–0.5, closed < 0.2.
 */
export function eyeOpenness(face: FaceResult): number | null {
  const m = face.mesh;
  if (!m || m.length < 468) return null;
  const ratio = (a: number, b: number, c: number, d: number) => {
    const h = Math.abs(m[c][1] - m[d][1]);
    return h > 0 ? Math.abs(m[a][1] - m[b][1]) / h : null;
  };
  const left = ratio(374, 386, 443, 450);
  const right = ratio(145, 159, 223, 230);
  if (left == null || right == null) return null;
  return (left + right) / 2;
}

/**
 * Detects one blink: eyes clearly open → clearly closed → open again, compared with this person's own
 * "open" level, so it works for small and large eyes alike.
 */
export class BlinkDetector {
  private recent: number[] = [];
  private closed = false;
  blinked = false;

  feed(openness: number | null): boolean {
    if (openness == null || this.blinked) return this.blinked;
    const baseline = this.recent.length ? Math.max(...this.recent) : 0;
    const enoughHistory = this.recent.length >= 4 && baseline > 0.15;

    if (!this.closed) {
      if (enoughHistory && (openness < baseline * 0.6 || openness < 0.18)) {
        this.closed = true;
      } else {
        this.recent.push(openness);
        if (this.recent.length > 20) this.recent.shift();
      }
    } else if (openness > baseline * 0.8) {
      this.blinked = true;
    }
    return this.blinked;
  }
}

export type FaceCheck = { ok: true; face: FaceResult } | { ok: false; hint: string };

/** Is there exactly one clear, large-enough face in the frame? */
export function checkFace(faces: FaceResult[], frameWidth: number): FaceCheck {
  if (faces.length === 0) return { ok: false, hint: "Look at the camera" };
  if (faces.length > 1) return { ok: false, hint: "Only one face in the camera, please" };
  const face = faces[0];
  if (face.box[2] < frameWidth * 0.22) return { ok: false, hint: "Move closer" };
  if ((face.faceScore ?? face.score) < 0.6) return { ok: false, hint: "Face the camera in good light" };
  return { ok: true, face };
}

/** JPEG snapshot of the current video frame, max 360 px wide (~20–40 KB). */
export function snapshot(video: HTMLVideoElement, maxWidth = 360): string {
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d")!.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.75);
}

/** Opens a camera; resolves with the stream once the video element is playing. */
export async function startCamera(video: HTMLVideoElement, facingMode: "user" | "environment") {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode, width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();
  return stream;
}

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export const EMBEDDING_SIZE = 1024;
/** Keep at most this many "learned" embeddings per student (added after very confident matches). */
const MAX_LEARNED = 5;
/** A match this far above the threshold is confident enough to learn from. */
const LEARN_MARGIN = 0.15;

export type FaceMode = "off" | "if_enrolled" | "required";

import { bestSimilarity, similarity, similarityFromL2 } from "@/lib/face-similarity";

export { similarity, similarityFromL2 };

export function isValidEmbedding(v: unknown): v is number[] {
  return Array.isArray(v) && v.length === EMBEDDING_SIZE && v.every((x) => typeof x === "number" && Number.isFinite(x));
}

/** pgvector returns "[0.1,0.2,…]" as a string. */
export function parseVector(v: unknown): number[] {
  return typeof v === "string" ? (JSON.parse(v) as number[]) : (v as number[]);
}

export function toVector(v: number[]): string {
  return `[${v.join(",")}]`;
}

export async function loadEmbeddings(db: SupabaseClient, studentId: string) {
  const { data } = await db.from("face_embeddings").select("id, embedding, source, created_at").eq("student_id", studentId);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    source: r.source as "enrollment" | "learned",
    created_at: r.created_at as string,
    embedding: parseVector(r.embedding),
  }));
}

export async function countEnrolled(db: SupabaseClient, studentId: string): Promise<number> {
  const { count } = await db
    .from("face_embeddings")
    .select("id", { count: "exact", head: true })
    .eq("student_id", studentId)
    .eq("source", "enrollment");
  return count ?? 0;
}

export async function getFaceSettings(db: SupabaseClient): Promise<{ mode: FaceMode; threshold: number }> {
  const { data } = await db.from("app_settings").select("face_mode, face_threshold").eq("id", 1).single();
  return { mode: (data?.face_mode as FaceMode) ?? "if_enrolled", threshold: data?.face_threshold ?? 0.5 };
}

/** Best similarity of `probe` against all of a student's stored embeddings. */
export function bestMatch(probe: number[], stored: { embedding: number[] }[]): number {
  return bestSimilarity(
    probe,
    stored.map((s) => s.embedding),
  );
}

/**
 * After a very confident match, store the new embedding so the system adapts to haircuts, glasses,
 * lighting and so on. Oldest learned embeddings are dropped beyond MAX_LEARNED.
 */
export async function maybeLearn(
  db: SupabaseClient,
  studentId: string,
  probe: number[],
  score: number,
  threshold: number,
  stored: { id: string; source: string; created_at: string }[],
) {
  if (score < Math.min(0.95, threshold + LEARN_MARGIN)) return;
  await db.from("face_embeddings").insert({ student_id: studentId, embedding: toVector(probe), source: "learned" });
  const learned = stored.filter((s) => s.source === "learned").sort((a, b) => a.created_at.localeCompare(b.created_at));
  const excess = learned.length + 1 - MAX_LEARNED;
  if (excess > 0) {
    await db
      .from("face_embeddings")
      .delete()
      .in(
        "id",
        learned.slice(0, excess).map((s) => s.id),
      );
  }
}

/** "data:image/jpeg;base64,…" → bytes, or null if it isn't a reasonably sized JPEG. */
export function decodeJpeg(dataUrl: unknown, maxBytes = 400_000): Buffer | null {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/jpeg;base64,")) return null;
  const buf = Buffer.from(dataUrl.slice("data:image/jpeg;base64,".length), "base64");
  if (buf.length < 1000 || buf.length > maxBytes) return null;
  // JPEG magic bytes
  return buf[0] === 0xff && buf[1] === 0xd8 ? buf : null;
}

/**
 * Similarity 0..1 between two face embeddings — the same formula Human.js uses
 * (euclidean distance, multiplier 25, normalised to the 0.2..0.8 range). Shared by server and browser.
 */
export function similarity(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return fromSquaredDistance(sum);
}

/** Same similarity, from a euclidean (L2) distance such as pgvector's `<->`. */
export function similarityFromL2(l2: number): number {
  return fromSquaredDistance(l2 * l2);
}

function fromSquaredDistance(sum: number): number {
  const dist = Math.round(100 * 25 * sum) / 100;
  if (dist === 0) return 1;
  const norm = (1 - Math.sqrt(dist) / 100 - 0.2) / (0.8 - 0.2);
  return Math.round(100 * Math.max(Math.min(norm, 1), 0)) / 100;
}

export function bestSimilarity(probe: ArrayLike<number>, stored: ArrayLike<number>[]): number {
  return stored.reduce<number>((best, s) => Math.max(best, similarity(probe, s)), 0);
}

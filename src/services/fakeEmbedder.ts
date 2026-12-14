import { EMBEDDING_DIMENSION, type Embedder } from './embedder.js';

/** Lowercase words and numbers: "Damaged tiles, 48 hours" → ["damaged", "tiles", "48", "hours"]. */
function tokens(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/** FNV-1a: a small, stable string hash, so the same word always lands in the same slot. */
function hash(word: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < word.length; i += 1) {
    h ^= word.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A stand-in for the real model in tests and CI: no download, fully deterministic.
 *
 * Each word adds 1 to a slot chosen by its hash ("bag of words"), then the vector is scaled to
 * length 1 like the real model's output. Texts that share words point the same way, so they get
 * a higher cosine similarity; texts with no words in common score about 0.
 */
export function createFakeEmbedder(dimension: number = EMBEDDING_DIMENSION): Embedder {
  if (!Number.isInteger(dimension) || dimension < 1) {
    throw new Error(`Fake embedder dimension must be a positive integer, got ${dimension}`);
  }

  function embedOne(text: string): Float32Array {
    const vector = new Float32Array(dimension);
    const words = tokens(text);
    // A text with no words still gets a unit vector (slot 0), so cosine is always defined.
    if (words.length === 0) {
      vector[0] = 1;
      return vector;
    }
    for (const word of words) {
      const slot = hash(word) % dimension;
      vector[slot] = (vector[slot] ?? 0) + 1;
    }
    let sumOfSquares = 0;
    for (const value of vector) sumOfSquares += value * value;
    const norm = Math.sqrt(sumOfSquares);
    for (let i = 0; i < dimension; i += 1) vector[i] = (vector[i] ?? 0) / norm;
    return vector;
  }

  return {
    dimension,
    async embed(texts: string[]): Promise<Float32Array[]> {
      return texts.map(embedOne);
    },
  };
}

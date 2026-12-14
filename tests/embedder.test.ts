import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROJECT_ROOT } from '../src/lib/paths.js';
import {
  createLocalEmbedder,
  EMBEDDING_DIMENSION,
  EMBEDDING_MODEL,
  MODEL_CACHE_DIR,
} from '../src/services/embedder.js';
import { createFakeEmbedder } from '../src/services/fakeEmbedder.js';

function length(vector: Float32Array): number {
  return Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
}

function cosine(a: Float32Array, b: Float32Array): number {
  return a.reduce((sum, value, i) => sum + value * (b[i] ?? 0), 0) / (length(a) * length(b));
}

describe('embedder settings', () => {
  it('uses MiniLM with 384 dimensions and caches it inside the project, not the cwd (Q53)', () => {
    expect(EMBEDDING_MODEL).toBe('Xenova/all-MiniLM-L6-v2');
    expect(EMBEDDING_DIMENSION).toBe(384);
    expect(MODEL_CACHE_DIR).toBe(join(PROJECT_ROOT, '.cache', 'models'));
  });

  it('creates the local embedder lazily: nothing loads for an empty batch (Q52)', async () => {
    const embedder = createLocalEmbedder();
    expect(embedder.dimension).toBe(384);
    await expect(embedder.embed([])).resolves.toEqual([]);
  });
});

describe('fake embedder', () => {
  const embedder = createFakeEmbedder();

  it('returns one 384-number unit vector per text, in order', async () => {
    const vectors = await embedder.embed(['return policy', 'credit terms', '']);
    expect(embedder.dimension).toBe(384);
    expect(vectors).toHaveLength(3);
    for (const vector of vectors) {
      expect(vector).toBeInstanceOf(Float32Array);
      expect(vector).toHaveLength(384);
      expect(length(vector)).toBeCloseTo(1, 5);
    }
  });

  it('is deterministic across calls and instances', async () => {
    const text = 'What is our return policy for damaged tiles?';
    const [first] = await embedder.embed([text]);
    const [second] = await createFakeEmbedder().embed([text]);
    expect(first).toEqual(second);
  });

  it('ignores case and punctuation', async () => {
    const [a, b] = await embedder.embed(['Damaged TILES!', 'damaged tiles']);
    expect(a).toEqual(b);
  });

  it('scores texts that share words higher than texts that do not', async () => {
    const [query, related, unrelated] = await embedder.embed([
      'return policy for damaged tiles',
      'Tiles damaged at delivery can be returned under this policy',
      'Employees get twelve days of casual leave',
    ]);
    if (!query || !related || !unrelated) throw new Error('missing vectors');
    expect(cosine(query, related)).toBeGreaterThan(cosine(query, unrelated));
  });

  it('supports a custom dimension and rejects a bad one', async () => {
    const small = createFakeEmbedder(8);
    const [vector] = await small.embed(['cement bags']);
    expect(small.dimension).toBe(8);
    expect(vector).toHaveLength(8);
    expect(() => createFakeEmbedder(0)).toThrow();
  });
});

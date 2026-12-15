/**
 * The ingest pipeline end to end (parse → chunk → embed → store) on copies of real sample docs,
 * with the fake embedder so nothing is downloaded.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { formatSummary, type IngestSummary, runIngest } from '../src/ingest/index.js';
import { AppError } from '../src/lib/errors.js';
import { displayPath, PROJECT_ROOT } from '../src/lib/paths.js';
import type { Embedder } from '../src/services/embedder.js';
import { createFakeEmbedder } from '../src/services/fakeEmbedder.js';
import { openVectorStore } from '../src/services/vectorStore.js';
import { companyPaths } from '../src/tenancy.js';
import {
  addCompany,
  makeDataDir,
  removeDataDir,
  TEST_DOCS,
  testConfig,
} from './helpers/workspace.js';

// Keep test output clean; the logger writes to stderr.
vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

/** The fake embedder, also recording every text it was asked to embed. */
function recordingEmbedder(): Embedder & { seen: string[] } {
  const inner = createFakeEmbedder();
  const seen: string[] = [];
  return {
    dimension: inner.dimension,
    seen,
    async embed(texts: string[]) {
      seen.push(...texts);
      return inner.embed(texts);
    },
  };
}

let dataDir: string;

beforeAll(async () => {
  dataDir = await makeDataDir();
});

afterAll(async () => {
  await removeDataDir(dataDir);
});

describe('runIngest on sample documents', () => {
  const config = () => testConfig(dataDir, 'test-co');
  let summary: IngestSummary;
  let embedder: ReturnType<typeof recordingEmbedder>;

  beforeAll(async () => {
    await addCompany(dataDir, 'test-co');
    embedder = recordingEmbedder();
    summary = await runIngest(config(), { embedder });
  }, 60_000);

  it('A2: the summary lists every file with section and chunk counts, and the total', () => {
    expect(summary.company).toBe('test-co');
    expect(summary.store).toBe('lancedb');
    expect(summary.skipped).toEqual([]);
    expect(summary.files.map((f) => f.document)).toEqual(
      [...TEST_DOCS].sort((a, b) => a.localeCompare(b)),
    );
    for (const file of summary.files) {
      expect(file.sections, file.document).toBeGreaterThan(0);
      expect(file.chunks, file.document).toBeGreaterThanOrEqual(file.sections);
    }
    expect(summary.totalChunks).toBe(summary.files.reduce((sum, f) => sum + f.chunks, 0));
  });

  it('A2: formatSummary shows each file name and the total', () => {
    const text = formatSummary(summary);
    for (const doc of TEST_DOCS) expect(text).toContain(doc);
    expect(text).toContain(`Files indexed: ${TEST_DOCS.length}`);
    expect(text).toContain(`Total chunks: ${summary.totalChunks}`);
    expect(text).not.toContain('Skipped');
  });

  it('A3: running ingest twice gives the same chunk count (a rebuild, not an append)', async () => {
    const store = await openVectorStore(companyPaths(config()));
    expect(await store.count()).toBe(summary.totalChunks);

    const second = await runIngest(config(), { embedder: createFakeEmbedder() });
    expect(second.totalChunks).toBe(summary.totalChunks);
    expect(await store.count()).toBe(summary.totalChunks);
  });

  it('ING-5: embeds "[Document > Section] text" but stores the raw text', async () => {
    expect(embedder.seen).toHaveLength(summary.totalChunks);
    expect(embedder.seen.some((t) => t.startsWith('[Return Policy > 3. Damaged'))).toBe(true);

    const store = await openVectorStore(companyPaths(config()));
    const [query] = await createFakeEmbedder().embed(['damaged broken tiles delivery photos']);
    if (!query) throw new Error('no query vector');
    const hits = await store.search(query, 5);
    expect(hits.length).toBeGreaterThan(0);
    for (const hit of hits) {
      expect(hit.text.startsWith('[')).toBe(false);
      expect(hit.text).not.toContain(`[${hit.document.replace(/\.\w+$/, '')} >`);
    }
  });
});

describe('ingest skips what it cannot read', () => {
  it('G1/G2: a corrupt PDF and a .txt file are skipped with a reason; the rest are indexed', async () => {
    const docsDir = await addCompany(dataDir, 'messy-co', ['Return Policy.pdf']);
    // Random-looking bytes with a .pdf name.
    const junk = Buffer.from(Array.from({ length: 2048 }, (_, i) => (i * 7919 + 13) % 256));
    await writeFile(join(docsDir, 'broken.pdf'), junk);
    await writeFile(join(docsDir, 'notes.txt'), 'Remember to call Ravi.');

    const summary = await runIngest(testConfig(dataDir, 'messy-co'), {
      embedder: createFakeEmbedder(),
    });
    expect(summary.files.map((f) => f.document)).toEqual(['Return Policy.pdf']);
    expect(summary.totalChunks).toBeGreaterThan(0);

    const skipped = new Map(summary.skipped.map((s) => [s.file, s.reason]));
    expect([...skipped.keys()].sort()).toEqual(['broken.pdf', 'notes.txt']);
    expect(skipped.get('broken.pdf')?.length).toBeGreaterThan(0);
    expect(skipped.get('notes.txt')).toBe('unsupported file type');

    const text = formatSummary(summary);
    expect(text).toContain('Skipped:');
    expect(text).toContain('broken.pdf');
    expect(text).toContain('notes.txt: unsupported file type');
  });

  it('an empty docs folder is an AppError "No readable documents", and nothing is written', async () => {
    await addCompany(dataDir, 'empty-co', []);
    const config = testConfig(dataDir, 'empty-co');
    const run = runIngest(config, { embedder: createFakeEmbedder() });
    await expect(run).rejects.toBeInstanceOf(AppError);
    await expect(run).rejects.toThrow(
      `No readable documents found in ${companyPaths(config).docsDir}. Nothing was indexed.`,
    );
    expect(await (await openVectorStore(companyPaths(config))).count()).toBe(0);
  });

  it('a company folder without docs/ is an AppError naming the folder to create', async () => {
    await mkdir(join(dataDir, 'no-docs-co'));
    const run = runIngest(testConfig(dataDir, 'no-docs-co'), { embedder: createFakeEmbedder() });
    await expect(run).rejects.toBeInstanceOf(AppError);
    // The real folder (here a temp folder outside the project), not a hard-coded data/... path.
    await expect(run).rejects.toThrow(
      `Put PDF and Word files in ${join(dataDir, 'no-docs-co', 'docs')}.`,
    );
  });

  it('ingest error messages use the real folder: relative inside the project, else absolute', () => {
    expect(displayPath(join(PROJECT_ROOT, 'data', 'acme', 'docs'))).toBe(
      join('data', 'acme', 'docs'),
    );
    const outside = join(dataDir, 'acme', 'docs');
    expect(displayPath(outside)).toBe(outside);
    expect(displayPath(PROJECT_ROOT)).toBe(PROJECT_ROOT);
  });

  it('an unknown company is an AppError, not a crash', async () => {
    const run = runIngest(testConfig(dataDir, 'no-such-co'), { embedder: createFakeEmbedder() });
    await expect(run).rejects.toBeInstanceOf(AppError);
    await expect(run).rejects.toThrow(/No data folder for company "no-such-co"/);
  });
});

import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as lancedb from '@lancedb/lancedb';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataError, NotFoundError } from '../src/lib/errors.js';
import { createFakeEmbedder } from '../src/services/fakeEmbedder.js';
import {
  type ChunkRecord,
  openVectorStore,
  type SearchHit,
  TABLE_NAME,
} from '../src/services/vectorStore.js';
import { type CompanyPaths, companyPaths } from '../src/tenancy.js';

const embedder = createFakeEmbedder();

const CHUNKS = [
  {
    document: 'Return Policy.pdf',
    section: '3. Damaged or Broken Goods',
    page: 2,
    text: 'Tiles found damaged at delivery must be reported within 48 hours for a free return.',
  },
  {
    document: 'Credit Terms.docx',
    section: 'Payment terms',
    page: null,
    text: 'Customers pay every invoice within 30 days of the invoice date.',
  },
  {
    document: 'Delivery SOP.pdf',
    section: '2. Unloading',
    page: 1,
    text: 'Drivers unload cement bags at the site gate and photograph damaged bags.',
  },
  {
    document: 'Leave Policy.docx',
    section: 'Casual leave',
    page: null,
    text: 'Employees get twelve days of casual leave each year.',
  },
] as const;

async function recordsFor(companyId: string): Promise<ChunkRecord[]> {
  const vectors = await embedder.embed(CHUNKS.map((chunk) => chunk.text));
  return CHUNKS.map((chunk, index) => ({
    id: `${companyId}:${chunk.document}:${index}`,
    company_id: companyId,
    document: chunk.document,
    section: chunk.section,
    page: chunk.page,
    chunk_index: index,
    text: chunk.text,
    vector: vectors[index] ?? new Float32Array(),
  }));
}

async function queryVector(text: string): Promise<Float32Array> {
  const [vector] = await embedder.embed([text]);
  if (!vector) throw new Error('no vector');
  return vector;
}

let dataDir: string;
let companyCounter = 0;

/** A fresh company folder per test, so tests never see each other's index. */
function freshCompany(): CompanyPaths {
  companyCounter += 1;
  return companyPaths({ companyId: `company-${companyCounter}`, dataDir });
}

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), 'mini-ai-brain-vectors-'));
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function expectSortedScores(hits: SearchHit[]): void {
  for (const hit of hits) {
    expect(hit.score).toBeGreaterThanOrEqual(0);
    expect(hit.score).toBeLessThanOrEqual(1);
  }
  for (let i = 1; i < hits.length; i += 1) {
    expect(hits[i - 1]?.score ?? 0).toBeGreaterThanOrEqual(hits[i]?.score ?? 0);
  }
}

describe('LanceDB vector store', () => {
  it('is the default store', async () => {
    const store = await openVectorStore(freshCompany());
    expect(store.kind).toBe('lancedb');
  });

  it('returns the nearest chunk first with a score in [0, 1]', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths);
    await store.replaceAll(await recordsFor(paths.companyId));

    const hits = await store.search(await queryVector('damaged tiles return'), 3);
    expect(hits).toHaveLength(3);
    expect(hits[0]).toMatchObject({
      document: 'Return Policy.pdf',
      section: '3. Damaged or Broken Goods',
      page: 2,
      chunk_index: 0,
    });
    expectSortedScores(hits);
  });

  it('gives an exact match a score of 1', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths);
    await store.replaceAll(await recordsFor(paths.companyId));
    const [hit] = await store.search(await queryVector(CHUNKS[3].text), 1);
    expect(hit?.document).toBe('Leave Policy.docx');
    expect(hit?.score).toBeCloseTo(1, 5);
  });

  it('round-trips a null page as null and a number as a number', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths);
    await store.replaceAll(await recordsFor(paths.companyId));

    const hits = await store.search(await queryVector('anything'), 10);
    const byDocument = new Map(hits.map((hit) => [hit.document, hit]));
    expect(byDocument.get('Credit Terms.docx')?.page).toBeNull();
    expect(byDocument.get('Delivery SOP.pdf')?.page).toBe(1);
  });

  it('A3: replacing twice leaves the same count, with no duplicates', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths);
    const records = await recordsFor(paths.companyId);
    await store.replaceAll(records);
    const first = await store.count();
    await store.replaceAll(records);
    expect(first).toBe(CHUNKS.length);
    expect(await store.count()).toBe(first);
    const hits = await store.search(await queryVector('policy'), 10);
    expect(hits).toHaveLength(CHUNKS.length);
  });

  it('respects the limit', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths);
    await store.replaceAll(await recordsFor(paths.companyId));
    expect(await store.search(await queryVector('policy'), 2)).toHaveLength(2);
  });

  it('a second store instance sees a re-ingest (no stale table handle)', async () => {
    const paths = freshCompany();
    const reader = await openVectorStore(paths);
    const writer = await openVectorStore(paths);
    const records = await recordsFor(paths.companyId);
    await writer.replaceAll(records);
    expect(await reader.count()).toBe(CHUNKS.length);
    await writer.replaceAll(records.slice(0, 1));
    expect(await reader.count()).toBe(1);
  });

  it('F5: never returns another company’s rows from the same table', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths);
    await store.replaceAll(await recordsFor(paths.companyId));

    // Plant another company's rows in the same table. Their text is an exact match for the
    // query, so without the company_id filter they would come first.
    const intruder = 'intruder-co';
    const query = 'secret salary list for intruder';
    const db = await lancedb.connect(paths.lanceDir);
    const table = await db.openTable(TABLE_NAME);
    await table.add([
      {
        id: `${intruder}:Secret.pdf:0`,
        company_id: intruder,
        document: 'Secret.pdf',
        section: 'Salaries',
        page: 1,
        chunk_index: 0,
        text: query,
        vector: Array.from(await queryVector(query)),
      },
    ]);
    expect(await table.countRows()).toBe(CHUNKS.length + 1);
    table.close();

    const hits = await store.search(await queryVector(query), 10);
    expect(hits).toHaveLength(CHUNKS.length);
    expect(hits.map((hit) => hit.document)).not.toContain('Secret.pdf');
    expect(await store.count()).toBe(CHUNKS.length);
  });

  it('refuses to index another company’s records', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths);
    const foreign = await recordsFor('someone-else');
    await expect(store.replaceAll(foreign)).rejects.toBeInstanceOf(DataError);
  });

  it('G3: search before any ingest says to run npm run ingest', async () => {
    const store = await openVectorStore(freshCompany());
    const search = store.search(await queryVector('return policy'), 5);
    await expect(search).rejects.toBeInstanceOf(NotFoundError);
    await expect(search).rejects.toThrow(/npm run ingest/);
    expect(await store.count()).toBe(0);
  });

  it('a query from a different-size model gets a clear DataError', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths);
    await store.replaceAll(await recordsFor(paths.companyId));
    const [small] = await createFakeEmbedder(8).embed(['return policy']);
    await expect(store.search(small ?? new Float32Array(), 5)).rejects.toThrow(/npm run ingest/);
  });

  it('an empty ingest gives an empty index, not a missing one', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths);
    await store.replaceAll([]);
    expect(await store.count()).toBe(0);
    await expect(store.search(await queryVector('policy'), 5)).resolves.toEqual([]);
  });
});

describe('JSON fallback store (Q37)', () => {
  it('G5b: forceJson and FORCE_JSON_STORE=1 both select the JSON store', async () => {
    expect((await openVectorStore(freshCompany(), { forceJson: true })).kind).toBe('json');
    vi.stubEnv('FORCE_JSON_STORE', '1');
    expect((await openVectorStore(freshCompany())).kind).toBe('json');
    // The explicit option wins over the environment.
    expect((await openVectorStore(freshCompany(), { forceJson: false })).kind).toBe('lancedb');
  });

  it('G5b: returns the same results in the same order as LanceDB', async () => {
    const lancePaths = freshCompany();
    const jsonPaths = freshCompany();
    const lance = await openVectorStore(lancePaths);
    const json = await openVectorStore(jsonPaths, { forceJson: true });
    await lance.replaceAll(await recordsFor(lancePaths.companyId));
    await json.replaceAll(await recordsFor(jsonPaths.companyId));

    for (const question of ['damaged tiles return', 'invoice payment days', 'casual leave']) {
      const vector = await queryVector(question);
      const fromLance = await lance.search(vector, 3);
      const fromJson = await json.search(vector, 3);
      expect(fromJson.map((hit) => hit.chunk_index)).toEqual(
        fromLance.map((hit) => hit.chunk_index),
      );
      fromJson.forEach((hit, i) => {
        const { score, ...rest } = hit;
        const { score: lanceScore, ...lanceRest } = fromLance[i] ?? { score: -1 };
        expect(rest).toEqual(lanceRest);
        expect(score).toBeCloseTo(lanceScore, 5);
      });
      expectSortedScores(fromJson);
    }
  });

  it('writes vectors.json atomically and A3: a second replace keeps the same count', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths, { forceJson: true });
    const records = await recordsFor(paths.companyId);
    await store.replaceAll(records);
    await store.replaceAll(records);
    expect(await store.count()).toBe(CHUNKS.length);
    const saved = JSON.parse(await readFile(paths.jsonVectorFile, 'utf8'));
    expect(saved.records).toHaveLength(CHUNKS.length);
    expect(saved.company_id).toBe(paths.companyId);
  });

  it('round-trips a null page as null', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths, { forceJson: true });
    await store.replaceAll(await recordsFor(paths.companyId));
    const hits = await store.search(await queryVector('invoice'), 10);
    expect(hits.find((hit) => hit.document === 'Credit Terms.docx')?.page).toBeNull();
  });

  it('F5: never returns another company’s rows from the same file', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths, { forceJson: true });
    await store.replaceAll(await recordsFor(paths.companyId));

    const query = 'secret salary list for intruder';
    const saved = JSON.parse(await readFile(paths.jsonVectorFile, 'utf8'));
    saved.records.push({
      id: 'intruder-co:Secret.pdf:0',
      company_id: 'intruder-co',
      document: 'Secret.pdf',
      section: 'Salaries',
      page: 1,
      chunk_index: 0,
      text: query,
      vector: Array.from(await queryVector(query)),
    });
    await writeFile(paths.jsonVectorFile, JSON.stringify(saved));

    const hits = await store.search(await queryVector(query), 10);
    expect(hits.map((hit) => hit.document)).not.toContain('Secret.pdf');
    expect(await store.count()).toBe(CHUNKS.length);
  });

  it('G3: search before any ingest says to run npm run ingest', async () => {
    const store = await openVectorStore(freshCompany(), { forceJson: true });
    await expect(store.search(await queryVector('policy'), 5)).rejects.toThrow(
      new NotFoundError(
        "The document index hasn't been built yet. Run `npm run ingest` (or `npm run setup`) in the project folder, then try again.",
      ),
    );
  });

  it('G3: an index built by the other store gives the same clear error, naming the mismatch', async () => {
    const lanceBuilt = freshCompany();
    await (await openVectorStore(lanceBuilt)).replaceAll(await recordsFor(lanceBuilt.companyId));
    const jsonReader = await openVectorStore(lanceBuilt, { forceJson: true });
    const fromJson = jsonReader.search(await queryVector('policy'), 5);
    await expect(fromJson).rejects.toBeInstanceOf(NotFoundError);
    await expect(fromJson).rejects.toThrow(
      new NotFoundError(
        'The document index was built with LanceDB, but the server is using the JSON fallback store. Run `npm run ingest` with the same FORCE_JSON_STORE setting the server uses (FORCE_JSON_STORE=1 for the JSON store), then try again.',
      ),
    );

    const jsonBuilt = freshCompany();
    await (await openVectorStore(jsonBuilt, { forceJson: true })).replaceAll(
      await recordsFor(jsonBuilt.companyId),
    );
    const lanceReader = await openVectorStore(jsonBuilt);
    const fromLance = lanceReader.search(await queryVector('policy'), 5);
    await expect(fromLance).rejects.toBeInstanceOf(NotFoundError);
    await expect(fromLance).rejects.toThrow(
      /built with the JSON fallback store, but the server is using LanceDB\. Run `npm run ingest` with the same FORCE_JSON_STORE setting/,
    );
  });

  it('a damaged vectors.json gives a DataError telling the owner to re-run ingest', async () => {
    const paths = freshCompany();
    const store = await openVectorStore(paths, { forceJson: true });
    await store.replaceAll(await recordsFor(paths.companyId));
    await writeFile(paths.jsonVectorFile, '{ not json');
    const search = store.search(await queryVector('policy'), 5);
    await expect(search).rejects.toBeInstanceOf(DataError);
    await expect(search).rejects.toThrow(/npm run ingest/);
  });

  it('refuses to index another company’s records', async () => {
    const store = await openVectorStore(freshCompany(), { forceJson: true });
    await expect(store.replaceAll(await recordsFor('someone-else'))).rejects.toBeInstanceOf(
      DataError,
    );
  });
});

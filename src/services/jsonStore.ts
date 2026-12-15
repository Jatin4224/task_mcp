import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DataError } from '../lib/errors.js';
import { log } from '../lib/log.js';
import type { CompanyPaths } from '../tenancy.js';
import {
  type ChunkRecord,
  checkRecords,
  dimensionMismatchError,
  distanceToScore,
  indexMissingError,
  type SearchHit,
  type VectorStore,
} from './vectorStoreCommon.js';

/** What vectors.json holds. Only the fallback store (Q37, F7) reads or writes it. */
interface JsonIndexFile {
  version: 1;
  company_id: string;
  dimension: number;
  records: Array<Omit<ChunkRecord, 'vector'> & { vector: number[] }>;
}

interface LoadedIndex {
  dimension: number;
  records: Array<Omit<ChunkRecord, 'vector'> & { vector: Float32Array; norm: number }>;
}

function norm(vector: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < vector.length; i += 1) {
    const value = vector[i] ?? 0;
    sum += value * value;
  }
  return Math.sqrt(sum);
}

/** Cosine distance, as LanceDB computes it: 1 − (a·b)/(|a||b|). A zero vector counts as unrelated. */
function cosineDistance(a: Float32Array, aNorm: number, b: Float32Array, bNorm: number): number {
  if (aNorm === 0 || bNorm === 0) return 1;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += (a[i] ?? 0) * (b[i] ?? 0);
  return 1 - dot / (aNorm * bNorm);
}

function damaged(file: string, reason: string): DataError {
  log.error('Vector index file is unreadable', { file, reason });
  return new DataError(
    'The document index file is damaged. Run `npm run ingest` again to rebuild it.',
  );
}

function parseIndex(file: string, raw: string): LoadedIndex {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw damaged(file, error instanceof Error ? error.message : String(error));
  }
  const index = parsed as Partial<JsonIndexFile> | null;
  if (
    index?.version !== 1 ||
    typeof index.dimension !== 'number' ||
    !Array.isArray(index.records)
  ) {
    throw damaged(file, 'unexpected structure');
  }
  try {
    return {
      dimension: index.dimension,
      records: index.records.map((record) => {
        if (!Array.isArray(record.vector) || record.vector.length !== index.dimension) {
          throw new Error(`chunk "${record.id}" has a bad vector`);
        }
        const vector = Float32Array.from(record.vector);
        return { ...record, vector, norm: norm(vector) };
      }),
    };
  } catch (error) {
    throw damaged(file, error instanceof Error ? error.message : String(error));
  }
}

/** Windows can briefly refuse a rename while another process has the target open. */
async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt >= 5 || (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES')) throw error;
      await new Promise((resolve) => setTimeout(resolve, 50 * attempt));
    }
  }
}

/**
 * The fallback store: every chunk in one JSON file, searched by brute-force cosine in JS.
 * Fine at this size (~150 chunks). Same interface and same company filter as LanceDB.
 */
export function createJsonStore(paths: CompanyPaths): VectorStore {
  const file = paths.jsonVectorFile;
  // Parsed once and reused until the file changes (a re-ingest replaces it).
  let cache: { mtimeMs: number; size: number; index: LoadedIndex } | undefined;

  /** The parsed index, or undefined if ingest hasn't written one. */
  async function load(): Promise<LoadedIndex | undefined> {
    const info = await stat(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    });
    if (!info) return undefined;
    if (cache && cache.mtimeMs === info.mtimeMs && cache.size === info.size) return cache.index;
    const index = parseIndex(file, await readFile(file, 'utf8'));
    cache = { mtimeMs: info.mtimeMs, size: info.size, index };
    return index;
  }

  return {
    kind: 'json',

    async replaceAll(records: ChunkRecord[]): Promise<void> {
      const dimension = checkRecords(records, paths.companyId) ?? 0;
      const content: JsonIndexFile = {
        version: 1,
        company_id: paths.companyId,
        dimension,
        records: records.map((record) => ({
          id: record.id,
          company_id: record.company_id,
          document: record.document,
          section: record.section,
          page: record.page,
          chunk_index: record.chunk_index,
          text: record.text,
          vector: Array.from(record.vector),
        })),
      };
      // Write a temp file and rename it over the old one, so a reader never sees half a file.
      await mkdir(dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      try {
        await writeFile(temp, JSON.stringify(content), 'utf8');
        await renameWithRetry(temp, file);
      } catch (error) {
        await rm(temp, { force: true });
        throw error;
      }
      cache = undefined;
    },

    async search(vector: Float32Array, limit: number): Promise<SearchHit[]> {
      const index = await load();
      if (!index) throw indexMissingError(paths, 'json');
      if (limit < 1) return [];
      const ownRecords = index.records.filter((record) => record.company_id === paths.companyId);
      if (ownRecords.length > 0 && index.dimension !== vector.length) {
        throw dimensionMismatchError(index.dimension, vector.length);
      }
      const queryNorm = norm(vector);
      return (
        ownRecords
          .map((record) => ({
            record,
            distance: cosineDistance(vector, queryNorm, record.vector, record.norm),
          }))
          // Array.prototype.sort is stable: equal distances keep ingest order.
          .sort((a, b) => a.distance - b.distance)
          .slice(0, Math.floor(limit))
          .map(({ record, distance }) => ({
            document: record.document,
            section: record.section,
            page: record.page,
            chunk_index: record.chunk_index,
            text: record.text,
            score: distanceToScore(distance),
          }))
      );
    },

    async count(): Promise<number> {
      const index = await load();
      if (!index) return 0;
      return index.records.filter((record) => record.company_id === paths.companyId).length;
    },
  };
}

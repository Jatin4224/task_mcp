import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DataError, NotFoundError } from '../lib/errors.js';
import type { CompanyPaths } from '../tenancy.js';

/** One searchable piece of a document (PRD §6.1, F10). */
export interface ChunkRecord {
  /** '<company>:<file>:<n>' */
  id: string;
  company_id: string;
  /** File name, e.g. 'Return Policy.pdf'. */
  document: string;
  /** Heading the chunk sits under, used in citations. */
  section: string;
  /** 1-based page for PDFs; null when unknown (DOCX). */
  page: number | null;
  chunk_index: number;
  /** Raw text shown to the owner (without the embedding prefix). */
  text: string;
  vector: Float32Array | number[];
}

export interface SearchHit {
  document: string;
  section: string;
  page: number | null;
  chunk_index: number;
  text: string;
  /** 1 − cosine distance, clamped to [0, 1]. Higher is more relevant. */
  score: number;
}

export type VectorStoreKind = 'lancedb' | 'json';

/** Bound to one company: writes reject other companies' rows, every search filters on it. */
export interface VectorStore {
  readonly kind: VectorStoreKind;
  /** Drops this company's index and writes these records instead (ingest is a full rebuild). */
  replaceAll(records: ChunkRecord[]): Promise<void>;
  /** Nearest chunks first. Throws NotFoundError if ingest has never run. */
  search(vector: Float32Array, limit: number): Promise<SearchHit[]>;
  /** This company's chunk count; 0 if there is no index yet. */
  count(): Promise<number>;
}

export const TABLE_NAME = 'doc_chunks';

/** Cosine distance (0 = same direction, 1 = unrelated, 2 = opposite) → score in [0, 1]. */
export function distanceToScore(distance: number): number {
  if (!Number.isFinite(distance)) return 0;
  return Math.min(1, Math.max(0, 1 - distance));
}

/** Single-quoted SQL string literal for LanceDB filters ('' escapes a quote). */
export function sqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

/**
 * Checks records before they are written: all belong to this company and all vectors have the
 * same length. Returns that length (undefined for an empty list).
 */
export function checkRecords(records: ChunkRecord[], companyId: string): number | undefined {
  let dimension: number | undefined;
  for (const record of records) {
    if (record.company_id !== companyId) {
      throw new DataError(
        `Refusing to index chunk "${record.id}": it belongs to company "${record.company_id}", not "${companyId}".`,
      );
    }
    dimension ??= record.vector.length;
    if (record.vector.length !== dimension || dimension === 0) {
      throw new DataError(
        `Chunk "${record.id}" has a vector of length ${record.vector.length}; expected ${dimension}.`,
      );
    }
  }
  return dimension;
}

/**
 * The owner-facing "run ingest first" error (TEST_CASES G3). If the other store kind has an
 * index (e.g. ingest ran with FORCE_JSON_STORE=1 but the server uses LanceDB), say so and name
 * the fix: re-run ingest with the same FORCE_JSON_STORE setting the server uses.
 */
export function indexMissingError(paths: CompanyPaths, kind: VectorStoreKind): NotFoundError {
  const otherIndexExists =
    kind === 'lancedb'
      ? existsSync(paths.jsonVectorFile)
      : existsSync(join(paths.lanceDir, `${TABLE_NAME}.lance`));
  const otherName = kind === 'lancedb' ? 'the JSON fallback store' : 'LanceDB';
  const thisName = kind === 'lancedb' ? 'LanceDB' : 'the JSON fallback store';
  if (otherIndexExists) {
    return new NotFoundError(
      `The document index was built with ${otherName}, but the server is using ${thisName}. ` +
        'Run `npm run ingest` with the same FORCE_JSON_STORE setting the server uses ' +
        '(FORCE_JSON_STORE=1 for the JSON store), then try again.',
    );
  }
  return new NotFoundError(
    "The document index hasn't been built yet. Run `npm run ingest` (or `npm run setup`) in the project folder, then try again.",
  );
}

/** "The index was built with a different model" (a vector length mismatch). */
export function dimensionMismatchError(indexed: number, query: number): DataError {
  return new DataError(
    `The document index was built with ${indexed}-number vectors but the search model makes ` +
      `${query}-number vectors. Run \`npm run ingest\` again to rebuild the index.`,
  );
}

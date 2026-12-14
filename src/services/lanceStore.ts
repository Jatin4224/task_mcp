import * as lancedb from '@lancedb/lancedb';
import { DataType, Field, FixedSizeList, Float32, Int32, Schema, Utf8 } from 'apache-arrow';
import type { CompanyPaths } from '../tenancy.js';
import { EMBEDDING_DIMENSION } from './embedder.js';
import {
  type ChunkRecord,
  checkRecords,
  dimensionMismatchError,
  distanceToScore,
  indexMissingError,
  type SearchHit,
  sqlString,
  TABLE_NAME,
  type VectorStore,
} from './vectorStoreCommon.js';

/**
 * An explicit schema rather than letting LanceDB guess: `page` is null for DOCX chunks, and
 * inference would turn it into Float64 (or fail if every page in the batch is null).
 */
function chunkSchema(dimension: number): Schema {
  return new Schema([
    new Field('id', new Utf8(), false),
    new Field('company_id', new Utf8(), false),
    new Field('document', new Utf8(), false),
    new Field('section', new Utf8(), false),
    new Field('page', new Int32(), true),
    new Field('chunk_index', new Int32(), false),
    new Field('text', new Utf8(), false),
    new Field(
      'vector',
      new FixedSizeList(dimension, new Field('item', new Float32(), true)),
      false,
    ),
  ]);
}

function vectorLength(schema: Schema): number | undefined {
  const type = schema.fields.find((field) => field.name === 'vector')?.type;
  // A type guard, not instanceof: LanceDB is CommonJS and loads apache-arrow's CJS build, while
  // this file imports the ESM build, so their classes differ (dual-package hazard).
  return DataType.isFixedSizeList(type) ? type.listSize : undefined;
}

/**
 * The LanceDB store: one table `doc_chunks` in the company's own `.lancedb` folder. Every query
 * also filters on company_id (TEN-4, defence in depth).
 *
 * The table is reopened on every call, so a running server sees a fresh `npm run ingest`
 * (an already-open table handle keeps reading the version it was opened at).
 */
export async function createLanceStore(paths: CompanyPaths): Promise<VectorStore> {
  const db = await lancedb.connect(paths.lanceDir);
  const companyFilter = `company_id = ${sqlString(paths.companyId)}`;

  async function openTable(): Promise<lancedb.Table | undefined> {
    const names = await db.tableNames();
    return names.includes(TABLE_NAME) ? db.openTable(TABLE_NAME) : undefined;
  }

  return {
    kind: 'lancedb',

    async replaceAll(records: ChunkRecord[]): Promise<void> {
      const dimension = checkRecords(records, paths.companyId) ?? EMBEDDING_DIMENSION;
      const schema = chunkSchema(dimension);
      const table =
        records.length === 0
          ? await db.createEmptyTable(TABLE_NAME, schema, { mode: 'overwrite' })
          : await db.createTable(
              TABLE_NAME,
              records.map((record) => ({
                id: record.id,
                company_id: record.company_id,
                document: record.document,
                section: record.section,
                page: record.page,
                chunk_index: record.chunk_index,
                text: record.text,
                vector: record.vector,
              })),
              { mode: 'overwrite', schema },
            );
      table.close();
    },

    async search(vector: Float32Array, limit: number): Promise<SearchHit[]> {
      const table = await openTable();
      if (!table) throw indexMissingError(paths, 'lancedb');
      try {
        if (limit < 1) return [];
        const indexed = vectorLength(await table.schema());
        if (indexed !== undefined && indexed !== vector.length) {
          throw dimensionMismatchError(indexed, vector.length);
        }
        const rows: Record<string, unknown>[] = await table
          .vectorSearch(vector)
          .distanceType('cosine')
          .where(companyFilter)
          // Listing _distance explicitly avoids a LanceDB deprecation warning.
          .select(['document', 'section', 'page', 'chunk_index', 'text', '_distance'])
          .limit(Math.floor(limit))
          .toArray();
        return rows.map((row) => ({
          document: String(row.document),
          section: String(row.section),
          page: row.page === null || row.page === undefined ? null : Number(row.page),
          chunk_index: Number(row.chunk_index),
          text: String(row.text),
          score: distanceToScore(Number(row._distance)),
        }));
      } finally {
        table.close();
      }
    },

    async count(): Promise<number> {
      const table = await openTable();
      if (!table) return 0;
      try {
        return await table.countRows(companyFilter);
      } finally {
        table.close();
      }
    },
  };
}

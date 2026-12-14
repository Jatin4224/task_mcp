import { log } from '../lib/log.js';
import type { CompanyPaths } from '../tenancy.js';
import { createJsonStore } from './jsonStore.js';
import type { VectorStore } from './vectorStoreCommon.js';

export type {
  ChunkRecord,
  SearchHit,
  VectorStore,
  VectorStoreKind,
} from './vectorStoreCommon.js';
export { TABLE_NAME } from './vectorStoreCommon.js';

export interface OpenVectorStoreOptions {
  /** Skip LanceDB and use the JSON store. Defaults to env FORCE_JSON_STORE (1/true/yes). */
  forceJson?: boolean;
}

function envForcesJson(): boolean {
  const value = process.env.FORCE_JSON_STORE?.trim().toLowerCase();
  return value === '1' || value === 'true' || value === 'yes';
}

/**
 * Opens the company's vector store: LanceDB normally, the JSON file store if LanceDB can't load
 * (e.g. no native binary for the platform, Q37) or if FORCE_JSON_STORE is set. `kind` says
 * which one is active.
 *
 * The two stores keep separate indexes (`.lancedb/` and `vectors.json`) and a store never reads
 * the other's: ingest and the server must run in the same mode. If they don't, search throws
 * the same "run `npm run ingest`" error as before any ingest, naming the mismatch.
 */
export async function openVectorStore(
  paths: CompanyPaths,
  options: OpenVectorStoreOptions = {},
): Promise<VectorStore> {
  if (options.forceJson ?? envForcesJson()) {
    log.warn('Using the JSON vector store instead of LanceDB (FORCE_JSON_STORE is set).', {
      company: paths.companyId,
    });
    return createJsonStore(paths);
  }
  try {
    // Imported here, not at the top, so a missing native LanceDB binary is a catchable error.
    const { createLanceStore } = await import('./lanceStore.js');
    return await createLanceStore(paths);
  } catch (error) {
    log.warn('LanceDB could not be loaded; falling back to the JSON vector store.', {
      company: paths.companyId,
      reason: error instanceof Error ? error.message : String(error),
    });
    return createJsonStore(paths);
  }
}

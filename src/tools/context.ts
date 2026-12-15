import type { Embedder } from '../services/embedder.js';
import type { VectorStore } from '../services/vectorStore.js';
import type { CompanyPaths } from '../tenancy.js';

/** Everything the three tools need, built once in server.ts (and replaced with fakes in tests). */
export interface ToolContext {
  companyId: string;
  companyName: string;
  paths: CompanyPaths;
  minRelevance: number;
  /** Fixed As-of date (AS_OF_DATE), or undefined to use today's date on every call. */
  asOfDate?: string;
  embedder: Embedder;
  openStore: () => Promise<VectorStore>;
}

/**
 * Document search: the logic behind the `search_documents` tool.
 *
 * Embeds the question with the same model used at ingest, asks the vector store for the
 * nearest chunks of THIS company only, and drops weak matches below MIN_RELEVANCE.
 * The threshold catches clearly unrelated questions (profit, revenue, salary). For
 * wrong-topic questions that still score in the "real answer" band, Claude decides from the
 * passages whether they answer the question (DECISIONS Q49).
 */
import type { Embedder } from './embedder.js';
import type { VectorStore } from './vectorStore.js';

/** How many nearest chunks to fetch before the threshold is applied (PRD §6.2). */
export const SEARCH_LIMIT = 5;

export const NOT_FOUND_MESSAGE = 'No relevant passage found in company documents.';

export interface SearchResult {
  document: string;
  section: string;
  page: number | null;
  score: number;
  text: string;
}

export interface SearchResponse {
  company: string;
  query: string;
  found: boolean;
  results: SearchResult[];
  message?: string;
  [key: string]: unknown;
}

export interface SearchDeps {
  companyId: string;
  minRelevance: number;
  embedder: Embedder;
  openStore: () => Promise<VectorStore>;
}

export async function searchDocuments(deps: SearchDeps, query: string): Promise<SearchResponse> {
  // Open the store first: if the index hasn't been built, say so before loading the model.
  const store = await deps.openStore();
  const [vector] = await deps.embedder.embed([query]);
  if (!vector) throw new Error('The embedder returned no vector for the query.');

  const hits = await store.search(vector, SEARCH_LIMIT);
  const results = hits
    .filter((hit) => hit.score >= deps.minRelevance)
    .map((hit) => ({
      document: hit.document,
      section: hit.section,
      page: hit.page,
      score: Math.round(hit.score * 1000) / 1000,
      text: hit.text,
    }));

  if (results.length === 0) {
    return {
      company: deps.companyId,
      query,
      found: false,
      results: [],
      message: NOT_FOUND_MESSAGE,
    };
  }
  return { company: deps.companyId, query, found: true, results };
}

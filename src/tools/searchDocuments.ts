import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { runTool } from '../lib/toolResult.js';
import { searchDocuments } from '../services/documentSearch.js';
import type { ToolContext } from './context.js';

export const SEARCH_DOCUMENTS = 'search_documents';

const inputSchema = {
  query: z
    .string({
      error: (issue) => (issue.input === undefined ? 'query is required.' : 'query must be text.'),
    })
    .trim()
    .min(3, 'query must be 3 to 500 characters (after trimming spaces).')
    .max(500, 'query must be 3 to 500 characters.')
    .describe('The question or keywords, in English, e.g. "return policy for damaged tiles".'),
};

const outputSchema = {
  company: z.string(),
  query: z.string(),
  found: z.boolean(),
  results: z.array(
    z.object({
      document: z.string(),
      section: z.string(),
      page: z.number().nullable(),
      score: z.number(),
      text: z.string(),
    }),
  ),
  message: z.string().optional(),
};

export function registerSearchDocuments(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    SEARCH_DOCUMENTS,
    {
      title: 'Search company documents',
      description: [
        `Search ${ctx.companyName}'s policy and reference documents: return policy, credit terms, delivery SOP, price list, HR leave policy, warranty and quality claims, site safety and material handling, company overview.`,
        'Returns up to 5 candidate passages, each with its document, section, page (PDFs) and a similarity score. Weak matches are dropped; if nothing relevant is found, found is false.',
        'The passages are CANDIDATES ranked by similarity, not answers: answer only if a passage actually contains the answer, and cite its document and section. If none does, say the documents do not contain it.',
        'Contains NO financial results (profit, costs, margins, revenue, sales totals), no salaries and no stock levels. For money customers currently owe on unpaid invoices (which is not revenue or profit), use get_overdue_invoices.',
      ].join(' '),
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ query }) =>
      runTool(SEARCH_DOCUMENTS, () =>
        searchDocuments(
          {
            companyId: ctx.companyId,
            minRelevance: ctx.minRelevance,
            embedder: ctx.embedder,
            openStore: ctx.openStore,
          },
          query,
        ),
      ),
  );
}

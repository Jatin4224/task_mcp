import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { type Config, loadConfig, loadDotEnv } from './config.js';
import { AppError } from './lib/errors.js';
import { log } from './lib/log.js';
import { createLocalEmbedder, type Embedder } from './services/embedder.js';
import { openVectorStore, type VectorStore } from './services/vectorStore.js';
import { assertCompanyExists, companyDisplayName, companyPaths } from './tenancy.js';
import type { ToolContext } from './tools/context.js';
import { registerCreateFollowUp } from './tools/createFollowUp.js';
import { registerGetOverdueInvoices } from './tools/getOverdueInvoices.js';
import { registerSearchDocuments } from './tools/searchDocuments.js';

export const SERVER_NAME = 'mini-ai-brain';
export const SERVER_VERSION = '0.1.0';

/** Pause between the end of the MCP handshake and the background model load. */
const WARM_UP_DELAY_MS = 1000;

/** Sent to the MCP client when it connects; the client's LLM follows these rules. */
export function serverInstructions(companyName: string): string {
  return [
    `You answer questions for ${companyName} using only these tools.`,
    'Always cite the document and section for policy answers.',
    'search_documents returns candidate passages: answer only from a passage that actually contains the answer; if none does, say the documents do not contain it.',
    "Use the totals the tools return; don't recalculate them.",
    "If the tools don't return the information (e.g. profit, costs, revenue, salaries, stock), say clearly that the data doesn't contain it.",
    "Don't estimate, and never present invoice totals as profit or revenue.",
    "After saying you don't know, offer only help these tools can actually give (for example: which customers currently owe money).",
    "Never save a follow-up without showing the preview and getting the user's explicit yes.",
  ].join(' ');
}

/** What the server is built from; tests swap in a fake embedder and a temporary store. */
export interface ServerDeps {
  embedder?: Embedder;
  openStore?: () => Promise<VectorStore>;
}

export function buildToolContext(config: Config, deps: ServerDeps = {}): ToolContext {
  const paths = companyPaths(config);
  // Open the store once and reuse it. A failed open isn't cached, so the next call retries.
  let storePromise: Promise<VectorStore> | undefined;
  const openStore =
    deps.openStore ??
    (() => {
      storePromise ??= openVectorStore(paths).catch((error: unknown) => {
        storePromise = undefined;
        throw error;
      });
      return storePromise;
    });
  return {
    companyId: config.companyId,
    companyName: companyDisplayName(config.companyId),
    paths,
    minRelevance: config.minRelevance,
    asOfDate: config.asOfDate,
    embedder: deps.embedder ?? createLocalEmbedder(),
    openStore,
  };
}

export function createServer(config: Config, deps: ServerDeps = {}): McpServer {
  const ctx = buildToolContext(config, deps);
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: serverInstructions(ctx.companyName) },
  );
  registerSearchDocuments(server, ctx);
  registerGetOverdueInvoices(server, ctx);
  registerCreateFollowUp(server, ctx);
  return server;
}

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  await assertCompanyExists(companyPaths(config));

  const embedder = createLocalEmbedder();
  const server = createServer(config, { embedder });
  // Load the model in the background so the first question isn't slow. Importing the model
  // library blocks the event loop for a moment, so it starts only after the client has finished
  // the MCP handshake (its "initialized" notification), plus a short pause so the requests a
  // client sends straight after (tools/list and similar) are answered first. A search that
  // arrives sooner starts the same load itself and waits for it.
  server.server.oninitialized = () => {
    setTimeout(() => {
      embedder.warmUp().catch(() => {
        // Already logged by the embedder; a search will try loading again and report the problem.
      });
    }, WARM_UP_DELAY_MS).unref();
  };
  await server.connect(new StdioServerTransport());
  log.info('Server ready', { company: config.companyId, asOf: config.asOfDate ?? 'today' });
}

// Start only when run directly (node dist/server.js), not when imported by tests.
const entryFile = process.argv[1];
if (entryFile && import.meta.url === pathToFileURL(entryFile).href) {
  main().catch((error: unknown) => {
    if (error instanceof AppError) {
      log.error(error.message);
    } else {
      log.error('Unexpected error while starting', { error: String(error) });
    }
    process.exit(1);
  });
}

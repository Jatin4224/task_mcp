import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { type Config, loadConfig, loadDotEnv } from './config.js';
import { AppError } from './lib/errors.js';
import { log } from './lib/log.js';
import { assertCompanyExists, companyDisplayName, companyPaths } from './tenancy.js';

export const SERVER_NAME = 'mini-ai-brain';
export const SERVER_VERSION = '0.1.0';

/** Sent to the MCP client when it connects; the client's LLM follows these rules. */
export function serverInstructions(companyName: string): string {
  return [
    `You answer questions for ${companyName} using only these tools.`,
    'Always cite the document and section for policy answers.',
    "Use the totals the tools return; don't recalculate them.",
    "If the tools don't return the information (e.g. profit, costs, revenue, salaries, stock), say clearly that the data doesn't contain it.",
    "Don't estimate, and never present invoice totals as profit or revenue.",
    "After saying you don't know, offer only help these tools can actually give (for example: which customers currently owe money).",
    "Never save a follow-up without showing the preview and getting the user's explicit yes.",
  ].join(' ');
}

export function createServer(config: Config): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { instructions: serverInstructions(companyDisplayName(config.companyId)) },
  );
  // The three tools are registered in milestone 4.
  return server;
}

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  await assertCompanyExists(companyPaths(config));

  const server = createServer(config);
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

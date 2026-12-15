/**
 * A real MCP client wired to a real server over an in-memory transport (no stdio, no model).
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Config } from '../../src/config.js';
import { createServer, type ServerDeps } from '../../src/server.js';
import { createFakeEmbedder } from '../../src/services/fakeEmbedder.js';

export interface Connected {
  client: Client;
  /** Calls a tool and narrows the SDK's union result to a plain CallToolResult. */
  call: (name: string, args?: Record<string, unknown>) => Promise<CallToolResult>;
  close: () => Promise<void>;
}

/**
 * A real MCP client/server pair. listTools() runs first so the client caches each tool's
 * outputSchema and validates every successful result against it.
 */
export async function connect(config: Config, deps: ServerDeps = {}): Promise<Connected> {
  const server = createServer(config, { embedder: createFakeEmbedder(), ...deps });
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  await client.listTools();
  return {
    client,
    call: async (name, args) =>
      (await client.callTool({ name, arguments: args })) as CallToolResult,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

/** The text of a result's first content block (where error messages go). */
export function textOf(result: CallToolResult): string {
  const first = result.content[0];
  return first?.type === 'text' ? first.text : '';
}

/**
 * The single place where tool outcomes become MCP results.
 *
 * - Success: the data as pretty JSON text (what the LLM reads) plus structuredContent.
 * - AppError: its message, marked isError, so the LLM can explain it to the owner.
 * - Anything else: a generic message; the details go to the stderr log only.
 *   Stack traces and file paths never reach the client.
 */
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { AppError } from './errors.js';
import { log } from './log.js';

export const UNEXPECTED_ERROR_MESSAGE =
  'Something went wrong on the server while doing this. Please try again; if it keeps happening, check the server log.';

export function toolSuccess(data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

export function toolError(error: unknown, toolName: string): CallToolResult {
  if (error instanceof AppError) {
    log.warn(`${toolName} refused`, { code: error.code, message: error.message });
    return { content: [{ type: 'text', text: error.message }], isError: true };
  }
  log.error(`${toolName} failed unexpectedly`, {
    error: error instanceof Error ? (error.stack ?? error.message) : String(error),
  });
  return { content: [{ type: 'text', text: UNEXPECTED_ERROR_MESSAGE }], isError: true };
}

/** Runs a tool's work and converts the outcome; tools never build results by hand. */
export async function runTool(
  toolName: string,
  work: () => Promise<Record<string, unknown>>,
): Promise<CallToolResult> {
  try {
    return toolSuccess(await work());
  } catch (error) {
    return toolError(error, toolName);
  }
}

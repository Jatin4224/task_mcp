/**
 * Logging that only ever writes to stderr.
 *
 * stdout carries the MCP protocol (JSON-RPC). A single stray console.log there corrupts
 * the stream and the client drops the connection, so nothing in this project prints to stdout.
 */
type Level = 'debug' | 'info' | 'warn' | 'error';

function write(level: Level, message: string, details?: Record<string, unknown>): void {
  const suffix = details ? ` ${JSON.stringify(details)}` : '';
  process.stderr.write(`[mini-ai-brain] ${level.toUpperCase()} ${message}${suffix}\n`);
}

export const log = {
  debug(message: string, details?: Record<string, unknown>): void {
    if (process.env.DEBUG) write('debug', message, details);
  },
  info(message: string, details?: Record<string, unknown>): void {
    write('info', message, details);
  },
  warn(message: string, details?: Record<string, unknown>): void {
    write('warn', message, details);
  },
  error(message: string, details?: Record<string, unknown>): void {
    write('error', message, details);
  },
};

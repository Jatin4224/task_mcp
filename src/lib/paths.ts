import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The project folder, worked out from this file's location (src/lib or dist/lib).
 *
 * Never use process.cwd() for data paths: Claude Desktop starts the server from its
 * own folder, so the current directory is not the project.
 */
export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** A path for messages: relative to the project folder when inside it (data/x/docs), else absolute. */
export function displayPath(path: string): string {
  const fromRoot = relative(PROJECT_ROOT, path);
  return fromRoot !== '' && !fromRoot.startsWith('..') && !isAbsolute(fromRoot) ? fromRoot : path;
}

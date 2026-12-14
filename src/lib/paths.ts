import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The project folder, worked out from this file's location (src/lib or dist/lib).
 *
 * Never use process.cwd() for data paths: Claude Desktop starts the server from its
 * own folder, so the current directory is not the project.
 */
export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

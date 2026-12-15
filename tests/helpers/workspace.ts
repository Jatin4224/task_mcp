/**
 * Shared set-up for the integration tests: a throwaway data folder with one or more companies.
 * The in-memory MCP client lives in mcpClient.ts.
 */
import { copyFile, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Config, loadConfig } from '../../src/config.js';
import { PROJECT_ROOT } from '../../src/lib/paths.js';

export const SAMPLE_DOCS_DIR = join(PROJECT_ROOT, 'data', 'sharma-building-supplies', 'docs');
export const FIXTURE_RECORDS_DIR = join(PROJECT_ROOT, 'tests', 'fixtures', 'records', 'test-co');

/** The three sample docs most tests use: two PDFs and one Word file. */
export const TEST_DOCS = ['Return Policy.pdf', 'Credit Terms.docx', 'Price List.pdf'];

export async function makeDataDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'mini-ai-brain-test-'));
}

/** LanceDB on Windows can hold files for a moment after closing, hence the retries. */
export async function removeDataDir(dataDir: string): Promise<void> {
  await rm(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/**
 * Creates data/<companyId>/ with the fixture CSVs (TEST_CASES §D) and a docs/ folder holding
 * copies of the named sample documents. Returns the docs folder.
 */
export async function addCompany(
  dataDir: string,
  companyId: string,
  docs: string[] = TEST_DOCS,
): Promise<string> {
  const root = join(dataDir, companyId);
  const docsDir = join(root, 'docs');
  await mkdir(docsDir, { recursive: true });
  for (const file of await readdir(FIXTURE_RECORDS_DIR)) {
    await copyFile(join(FIXTURE_RECORDS_DIR, file), join(root, file));
  }
  for (const doc of docs) {
    await copyFile(join(SAMPLE_DOCS_DIR, doc), join(docsDir, doc));
  }
  return docsDir;
}

export function testConfig(
  dataDir: string,
  companyId: string,
  overrides: Record<string, string> = {},
): Config {
  return loadConfig({
    COMPANY_ID: companyId,
    DATA_DIR: dataDir,
    AS_OF_DATE: '2026-12-14',
    MIN_RELEVANCE: '0',
    ...overrides,
  });
}

/**
 * `npm run ingest`: turns one company's documents into searchable chunks.
 *
 *   data/<company>/docs/*.pdf|*.docx → sections (parsers.ts) → chunks (chunker.ts)
 *   → vectors (embedder.ts) → data/<company>/.lancedb (vectorStore.ts)
 *
 * Each run rebuilds the company's index from scratch, so running it twice gives the same result.
 * A file that can't be read is reported and skipped; it never stops the run.
 */
import { readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Config, loadConfig, loadDotEnv } from '../config.js';
import { AppError } from '../lib/errors.js';
import { log } from '../lib/log.js';
import { displayPath } from '../lib/paths.js';
import { createLocalEmbedder, type Embedder } from '../services/embedder.js';
import { type ChunkRecord, openVectorStore } from '../services/vectorStore.js';
import { assertCompanyExists, companyPaths } from '../tenancy.js';
import { type Chunk, chunkSections } from './chunker.js';
import { parseDocumentFile, SUPPORTED_EXTENSIONS } from './parsers.js';

/** How many chunks are embedded in one model call. */
const EMBED_BATCH_SIZE = 32;

export interface IngestSummary {
  company: string;
  store: 'lancedb' | 'json';
  files: { document: string; sections: number; chunks: number }[];
  skipped: { file: string; reason: string }[];
  totalChunks: number;
  durationMs: number;
}

export interface IngestOptions {
  embedder?: Embedder;
  forceJson?: boolean;
}

export async function runIngest(
  config: Config,
  options: IngestOptions = {},
): Promise<IngestSummary> {
  const started = Date.now();
  const paths = companyPaths(config);
  await assertCompanyExists(paths);

  let fileNames: string[];
  try {
    fileNames = (await readdir(paths.docsDir)).sort((a, b) => a.localeCompare(b));
  } catch {
    throw new AppError(
      `No docs folder found for company "${config.companyId}". Put PDF and Word files in ${displayPath(paths.docsDir)}.`,
      'NOT_FOUND',
    );
  }

  const files: IngestSummary['files'] = [];
  const skipped: IngestSummary['skipped'] = [];
  const chunks: Chunk[] = [];

  for (const fileName of fileNames) {
    if (!SUPPORTED_EXTENSIONS.includes(extname(fileName).toLowerCase())) {
      log.warn('Skipping unsupported file (only .pdf and .docx are read)', { file: fileName });
      skipped.push({ file: fileName, reason: 'unsupported file type' });
      continue;
    }
    try {
      const sections = await parseDocumentFile(join(paths.docsDir, fileName));
      if (!sections || sections.length === 0) {
        log.warn('No text sections found; skipping', { file: fileName });
        skipped.push({ file: fileName, reason: 'no text found' });
        continue;
      }
      const fileChunks = chunkSections(sections);
      chunks.push(...fileChunks);
      files.push({ document: fileName, sections: sections.length, chunks: fileChunks.length });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      log.error('Could not read file; skipping it', { file: fileName, reason });
      skipped.push({ file: fileName, reason });
    }
  }

  if (chunks.length === 0) {
    throw new AppError(
      `No readable documents found in ${displayPath(paths.docsDir)}. Nothing was indexed.`,
      'NOT_FOUND',
    );
  }

  const embedder = options.embedder ?? createLocalEmbedder();
  const vectors: Float32Array[] = [];
  for (let start = 0; start < chunks.length; start += EMBED_BATCH_SIZE) {
    const batch = chunks.slice(start, start + EMBED_BATCH_SIZE);
    vectors.push(...(await embedder.embed(batch.map((chunk) => chunk.embedText))));
  }

  const records: ChunkRecord[] = chunks.map((chunk, i) => {
    const vector = vectors[i];
    if (!vector) throw new Error(`Missing embedding for chunk ${i}`);
    return {
      id: `${config.companyId}:${chunk.document}:${chunk.chunk_index}`,
      company_id: config.companyId,
      document: chunk.document,
      section: chunk.section,
      page: chunk.page,
      chunk_index: chunk.chunk_index,
      text: chunk.text,
      vector,
    };
  });

  const store = await openVectorStore(paths, { forceJson: options.forceJson });
  await store.replaceAll(records);

  return {
    company: config.companyId,
    store: store.kind,
    files,
    skipped,
    totalChunks: records.length,
    durationMs: Date.now() - started,
  };
}

/** The human-readable report printed at the end of `npm run ingest`. */
export function formatSummary(summary: IngestSummary): string {
  const width = Math.max(...summary.files.map((f) => f.document.length), 'Document'.length);
  const lines = [
    `Ingest finished for ${summary.company} (${summary.store} store)`,
    '',
    `  ${'Document'.padEnd(width)}  Sections  Chunks`,
    ...summary.files.map(
      (f) =>
        `  ${f.document.padEnd(width)}  ${String(f.sections).padStart(8)}  ${String(f.chunks).padStart(6)}`,
    ),
    '',
    `  Files indexed: ${summary.files.length}   Total chunks: ${summary.totalChunks}   Time: ${(summary.durationMs / 1000).toFixed(1)} s`,
  ];
  if (summary.skipped.length > 0) {
    lines.push('', '  Skipped:', ...summary.skipped.map((s) => `    ${s.file}: ${s.reason}`));
  }
  return lines.join('\n');
}

async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  log.info('Ingest started (the first run downloads the embedding model, about 90 MB)', {
    company: config.companyId,
  });
  const summary = await runIngest(config);
  // A command-line report, not MCP traffic; stderr keeps stdout clean everywhere (AGENTS.md).
  process.stderr.write(`\n${formatSummary(summary)}\n`);
}

const entryFile = process.argv[1];
if (entryFile && import.meta.url === pathToFileURL(entryFile).href) {
  main().catch((error: unknown) => {
    if (error instanceof AppError) {
      log.error(error.message);
    } else {
      log.error('Ingest failed unexpectedly', {
        error: error instanceof Error ? (error.stack ?? error.message) : String(error),
      });
    }
    process.exit(1);
  });
}

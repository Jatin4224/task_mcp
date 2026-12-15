import { join } from 'node:path';
import type { FeatureExtractionPipeline } from '@huggingface/transformers';
import { ConfigError, NotFoundError } from '../lib/errors.js';
import { log } from '../lib/log.js';
import { PROJECT_ROOT } from '../lib/paths.js';

/** Turns texts into vectors. Ingest and search must use the same embedder. */
export interface Embedder {
  readonly dimension: number;
  /** One vector per text, in the same order. */
  embed(texts: string[]): Promise<Float32Array[]>;
}

/** The real embedder, plus a way to start loading the model early without waiting for it. */
export type LocalEmbedder = Embedder & {
  /** Starts (or joins) the model load. Resolves once the model is ready. */
  warmUp(): Promise<void>;
};

export const EMBEDDING_MODEL = 'Xenova/all-MiniLM-L6-v2';
export const EMBEDDING_DIMENSION = 384;
/** Where the model is downloaded once and then read from (git-ignored). Never cwd-relative. */
export const MODEL_CACHE_DIR = join(PROJECT_ROOT, '.cache', 'models');

/** Texts per model call: keeps memory flat when ingest embeds every chunk at once. */
const BATCH_SIZE = 32;

/**
 * One load per process: every embedder (and every concurrent caller) shares this promise.
 * Reset on failure so a later call can try again (e.g. once the network is back).
 */
let modelPromise: Promise<FeatureExtractionPipeline> | undefined;

async function loadModel(): Promise<FeatureExtractionPipeline> {
  const started = Date.now();
  // Imported lazily so the server starts fast and tests that use the fake embedder never load
  // the ONNX runtime.
  let transformers: typeof import('@huggingface/transformers');
  try {
    transformers = await import('@huggingface/transformers');
  } catch (error) {
    // Usually the ONNX runtime has no native build for this machine (e.g. Intel Macs).
    log.error('Could not load the model runtime (@huggingface/transformers / onnxruntime-node)', {
      platform: `${process.platform}-${process.arch}`,
      reason: error instanceof Error ? error.message : String(error),
    });
    throw new ConfigError(
      `The local search model can't run on this machine (${process.platform}-${process.arch}): its ` +
        'runtime has builds for Windows (x64/arm64), macOS on Apple Silicon and Linux (x64/arm64) only.',
    );
  }
  const { env, LogLevel, pipeline } = transformers;
  env.cacheDir = MODEL_CACHE_DIR;
  // The library prints info/debug messages with console.log, i.e. on stdout, which is the MCP
  // channel. WARNING and above go to stderr, so never go below WARNING.
  env.logLevel = LogLevel.WARNING;
  try {
    // No progress_callback: without one the library prints no progress bar.
    // dtype pinned to fp32 so the same file (onnx/model.onnx) is always used.
    const extractor = await pipeline('feature-extraction', EMBEDDING_MODEL, { dtype: 'fp32' });
    log.info('Embedding model loaded', { model: EMBEDDING_MODEL, ms: Date.now() - started });
    return extractor;
  } catch (error) {
    log.error('Could not load the embedding model', {
      model: EMBEDDING_MODEL,
      cacheDir: MODEL_CACHE_DIR,
      reason: error instanceof Error ? error.message : String(error),
    });
    throw new NotFoundError(
      `The search model (${EMBEDDING_MODEL}) could not be loaded. The first run downloads it ` +
        '(about 90 MB) into the .cache/models folder, so it needs an internet connection once. ' +
        'Check the connection and try again.',
    );
  }
}

function getModel(): Promise<FeatureExtractionPipeline> {
  if (!modelPromise) {
    modelPromise = loadModel();
    modelPromise.catch(() => {
      modelPromise = undefined;
    });
  }
  return modelPromise;
}

/**
 * The local MiniLM embedder (mean pooling, L2-normalised, 384 numbers per text).
 * Nothing loads until the first embed() or warmUp().
 */
export function createLocalEmbedder(): LocalEmbedder {
  return {
    dimension: EMBEDDING_DIMENSION,

    async warmUp(): Promise<void> {
      await getModel();
    },

    async embed(texts: string[]): Promise<Float32Array[]> {
      if (texts.length === 0) return [];
      const extractor = await getModel();
      const vectors: Float32Array[] = [];
      for (let start = 0; start < texts.length; start += BATCH_SIZE) {
        const batch = texts.slice(start, start + BATCH_SIZE);
        const output = await extractor(batch, { pooling: 'mean', normalize: true });
        const [rows, width] = output.dims;
        if (rows !== batch.length || width !== EMBEDDING_DIMENSION) {
          throw new Error(
            `Embedding model returned shape [${output.dims.join(', ')}], expected [${batch.length}, ${EMBEDDING_DIMENSION}]`,
          );
        }
        const data = output.data as Float32Array;
        for (let row = 0; row < rows; row += 1) {
          // slice() copies, so each vector owns its memory rather than viewing the batch buffer.
          vectors.push(data.slice(row * width, (row + 1) * width));
        }
      }
      return vectors;
    },
  };
}

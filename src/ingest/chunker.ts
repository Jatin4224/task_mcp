/**
 * Turns parsed sections into chunks ready to embed (PRD §6.1 ING-2, ING-3, ING-5; Q51).
 *
 * - One section becomes one chunk when it is short enough.
 * - A longer section is cut into windows of up to `maxWords` words that overlap by
 *   `overlapWords`, all keeping the section's name, because all-MiniLM-L6-v2 stops reading
 *   at 256 tokens.
 * - Tables are not special (Q51): a price table is chunked like any other section.
 * - `embedText` adds "[Document title > Section] " in front, so the embedding knows the
 *   context; `text` stays clean for showing to the owner.
 * - A sub-chunk keeps the section's `page` (where its heading is), so a citation always
 *   points at the start of the section.
 *
 * Pure: no file or network access, so it is easy to test.
 */
import { parse } from 'node:path';
import type { ParsedSection } from './parsers.js';

export interface Chunk {
  document: string;
  section: string;
  page: number | null;
  /** 0-based position of the chunk within its document, counted across all its sections. */
  chunk_index: number;
  /** Raw text, shown to the owner. */
  text: string;
  /** "[Return Policy > 3. Damaged or Broken Goods on Delivery] Tiles, cement bags…" */
  embedText: string;
}

export interface ChunkOptions {
  /** Most words in one chunk. Default 180. */
  maxWords?: number;
  /** Words repeated from the end of one sub-chunk at the start of the next. Default 30. */
  overlapWords?: number;
}

export const DEFAULT_MAX_WORDS = 180;
export const DEFAULT_OVERLAP_WORDS = 30;

/** 'Return Policy.pdf' → 'Return Policy'. */
export function documentTitle(fileName: string): string {
  return parse(fileName).name;
}

/**
 * Splits text into windows of words. Each window is a slice of the original text, so line
 * breaks (one table row per line) survive inside a window.
 */
function windows(text: string, maxWords: number, overlapWords: number): string[] {
  const words = [...text.matchAll(/\S+/g)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
  if (words.length === 0) return [];
  if (words.length <= maxWords) return [text.trim()];

  const step = maxWords - overlapWords;
  const out: string[] = [];
  for (let first = 0; ; first += step) {
    const last = Math.min(first + maxWords, words.length) - 1;
    const from = words[first];
    const to = words[last];
    if (from === undefined || to === undefined) break;
    out.push(text.slice(from.start, to.end));
    if (last === words.length - 1) break;
  }
  return out;
}

export function chunkSections(sections: ParsedSection[], options: ChunkOptions = {}): Chunk[] {
  const maxWords = options.maxWords ?? DEFAULT_MAX_WORDS;
  const overlapWords = options.overlapWords ?? DEFAULT_OVERLAP_WORDS;
  if (!Number.isInteger(maxWords) || maxWords < 1) {
    throw new RangeError(`maxWords must be a whole number of at least 1 (got ${maxWords})`);
  }
  if (!Number.isInteger(overlapWords) || overlapWords < 0 || overlapWords >= maxWords) {
    throw new RangeError(
      `overlapWords must be a whole number from 0 to maxWords - 1 (got ${overlapWords})`,
    );
  }

  const nextIndex = new Map<string, number>();
  const chunks: Chunk[] = [];
  for (const { document, section, page, text } of sections) {
    const prefix = `[${documentTitle(document)} > ${section}] `;
    for (const piece of windows(text, maxWords, overlapWords)) {
      const chunkIndex = nextIndex.get(document) ?? 0;
      nextIndex.set(document, chunkIndex + 1);
      chunks.push({
        document,
        section,
        page,
        chunk_index: chunkIndex,
        text: piece,
        embedText: prefix + piece,
      });
    }
  }
  return chunks;
}

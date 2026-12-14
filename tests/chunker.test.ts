import { describe, expect, it } from 'vitest';
import { chunkSections, documentTitle } from '../src/ingest/chunker.js';
import type { ParsedSection } from '../src/ingest/parsers.js';

/** "w1 w2 … wN" so every word is unique and overlaps are easy to check. */
function words(count: number, from = 1): string {
  return Array.from({ length: count }, (_, i) => `w${from + i}`).join(' ');
}

function section(overrides: Partial<ParsedSection> = {}): ParsedSection {
  return {
    document: 'Return Policy.pdf',
    section: '3. Damaged or Broken Goods on Delivery',
    page: 1,
    text: 'Tiles, cement bags or any other goods that arrive damaged must be reported.',
    ...overrides,
  };
}

const wordList = (text: string) => text.split(/\s+/).filter(Boolean);

describe('documentTitle', () => {
  it('drops the extension', () => {
    expect(documentTitle('Return Policy.pdf')).toBe('Return Policy');
    expect(documentTitle('Site Safety and Material Handling.docx')).toBe(
      'Site Safety and Material Handling',
    );
  });
});

describe('chunkSections', () => {
  it('ING-2: a short section becomes exactly one chunk', () => {
    const chunks = chunkSections([section()]);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({
      document: 'Return Policy.pdf',
      section: '3. Damaged or Broken Goods on Delivery',
      page: 1,
      chunk_index: 0,
      text: section().text,
    });
  });

  it('ING-3: a 400-word section becomes sub-chunks of ≤180 words with a 30-word overlap', () => {
    const chunks = chunkSections([section({ text: words(400) })]);
    expect(chunks.length).toBeGreaterThan(1);

    for (const chunk of chunks) {
      expect(wordList(chunk.text).length).toBeLessThanOrEqual(180);
      expect(chunk.section).toBe('3. Damaged or Broken Goods on Delivery');
      expect(chunk.page).toBe(1);
    }
    for (let i = 1; i < chunks.length; i++) {
      const previous = wordList(chunks[i - 1]?.text ?? '');
      const current = wordList(chunks[i]?.text ?? '');
      expect(current.slice(0, 30)).toEqual(previous.slice(-30));
      expect(current[30]).not.toBe(previous[previous.length - 1]);
    }
    // Nothing is lost: the first word and the last word are both covered.
    expect(wordList(chunks[0]?.text ?? '')[0]).toBe('w1');
    expect(wordList(chunks[chunks.length - 1]?.text ?? '').at(-1)).toBe('w400');
    expect(chunks.map((c) => wordList(c.text).length)).toEqual([180, 180, 100]);
  });

  it('ING-3: a section of exactly 180 words stays one chunk', () => {
    expect(chunkSections([section({ text: words(180) })])).toHaveLength(1);
  });

  it('keeps line breaks (one table row per line) inside a sub-chunk', () => {
    const rows = Array.from({ length: 60 }, (_, i) => `Product ${i} 50 kg bag 4${i}0.00`).join(
      '\n',
    );
    const chunks = chunkSections([section({ text: rows })]);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]?.text.split('\n')[0]).toBe('Product 0 50 kg bag 400.00');
  });

  it('chunk_index counts per document, across all its sections', () => {
    const chunks = chunkSections([
      section({ section: '1. Purpose and Scope', text: 'Short.' }),
      section({ section: '2. Standard Returns', text: words(400) }),
      section({ document: 'Credit Terms.docx', section: '1. Purpose', page: null }),
      section({ section: '3. Damaged or Broken Goods on Delivery' }),
      section({ document: 'Credit Terms.docx', section: '2. Eligibility', page: null }),
    ]);
    const indexes = (doc: string) =>
      chunks.filter((c) => c.document === doc).map((c) => c.chunk_index);
    expect(indexes('Return Policy.pdf')).toEqual([0, 1, 2, 3, 4]);
    expect(indexes('Credit Terms.docx')).toEqual([0, 1]);
  });

  it('ING-5: embedText is "[Document title > Section] text"; text has no prefix', () => {
    const [chunk] = chunkSections([section()]);
    expect(chunk?.embedText).toBe(
      '[Return Policy > 3. Damaged or Broken Goods on Delivery] Tiles, cement bags or any other goods that arrive damaged must be reported.',
    );
    expect(chunk?.text.startsWith('[')).toBe(false);
  });

  it('skips sections with no text', () => {
    const chunks = chunkSections([
      section({ section: '1. Empty', text: '' }),
      section({ section: '2. Blank', text: '  \n\t ' }),
      section({ section: '3. Real' }),
    ]);
    expect(chunks.map((c) => [c.section, c.chunk_index])).toEqual([['3. Real', 0]]);
  });

  it('honours custom sizes and rejects an overlap that is not smaller than the size', () => {
    const chunks = chunkSections([section({ text: words(10) })], { maxWords: 4, overlapWords: 1 });
    expect(chunks.map((c) => c.text)).toEqual(['w1 w2 w3 w4', 'w4 w5 w6 w7', 'w7 w8 w9 w10']);
    expect(() => chunkSections([section()], { maxWords: 30, overlapWords: 30 })).toThrow(
      RangeError,
    );
  });
});

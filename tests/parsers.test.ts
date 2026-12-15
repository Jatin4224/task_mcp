/**
 * Parses the real committed documents, exactly as ingest will (PRD §6.1 ING-1, ING-2, ING-7).
 */
import { copyFile, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type ParsedSection,
  parseDocumentFile,
  SUPPORTED_EXTENSIONS,
  sectionsFromPdfLines,
} from '../src/ingest/parsers.js';
import { DataError } from '../src/lib/errors.js';
import { PROJECT_ROOT } from '../src/lib/paths.js';

const docsDir = join(PROJECT_ROOT, 'data', 'sharma-building-supplies', 'docs');
const parsed = new Map<string, ParsedSection[]>();
let tempDir: string;

beforeAll(async () => {
  for (const file of await readdir(docsDir)) {
    const sections = await parseDocumentFile(join(docsDir, file));
    if (sections) parsed.set(file, sections);
  }
  tempDir = await mkdtemp(join(tmpdir(), 'mini-ai-brain-parsers-'));
});

afterAll(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

function sectionsOf(file: string): ParsedSection[] {
  const sections = parsed.get(file);
  if (!sections) throw new Error(`${file} was not parsed`);
  return sections;
}

describe('parseDocumentFile on the real documents', () => {
  it('ING-1: parses all 8 documents (4 PDF, 4 DOCX)', () => {
    const files = [...parsed.keys()];
    expect(files).toHaveLength(8);
    expect(files.filter((f) => extname(f) === '.pdf')).toHaveLength(4);
    expect(files.filter((f) => extname(f) === '.docx')).toHaveLength(4);
  });

  it('ING-2: every document has at least 3 sections, each named "N. Heading" with text', () => {
    for (const [file, sections] of parsed) {
      expect(sections.length, file).toBeGreaterThanOrEqual(3);
      sections.forEach((s, i) => {
        expect(s.document).toBe(file);
        expect(s.section).toMatch(/^\d+\. /);
        expect(s.section.startsWith(`${i + 1}. `), `${file}: ${s.section}`).toBe(true);
        expect(s.text.trim(), `${file}: ${s.section}`).not.toBe('');
      });
    }
  });

  it('leaves out the footer, the page numbers and the title/version preamble', () => {
    for (const [file, sections] of parsed) {
      for (const s of sections) {
        expect(s.text, file).not.toContain('Fictional sample data');
        expect(s.text, file).not.toMatch(/Page \d+ of \d+/);
        expect(s.text, file).not.toMatch(/Version .* Effective/);
        expect(s.section, file).not.toMatch(/Version|Fictional/);
      }
    }
  });

  it('Return Policy has "3. Damaged or Broken Goods…" on page 1 with the 48-hour rule', () => {
    const damaged = sectionsOf('Return Policy.pdf').find((s) =>
      s.section.startsWith('3. Damaged or Broken Goods'),
    );
    expect(damaged?.page).toBeGreaterThanOrEqual(1);
    expect(damaged?.page).toBe(1);
    expect(damaged?.text).toContain('within 48 hours of delivery');
  });

  it('a section that starts on page 2 gets page 2', () => {
    const refunds = sectionsOf('Return Policy.pdf').find((s) => s.section.startsWith('6. '));
    expect(refunds?.page).toBe(2);
  });

  it('Q51: the Price List cement table is one section, one row per line, with prices', () => {
    const cement = sectionsOf('Price List.pdf').find((s) => s.section === '2. Cement');
    expect(cement?.text).toContain('OPC 53');
    expect(cement?.text).toMatch(/OPC 53 Grade Cement 50 kg bag 420\.00/);
    expect(cement?.text.split('\n')).toHaveLength(6); // header + 5 products
  });

  it('a section that runs onto the next page keeps its rows and its first page', () => {
    const accessories = sectionsOf('Price List.pdf').find((s) => s.section.startsWith('5. '));
    expect(accessories?.page).toBe(1);
    expect(accessories?.text).toContain('Wall Putty 40 kg bag 780.00');
  });

  it('joins wrapped PDF lines back into sentences', () => {
    const purpose = sectionsOf('Delivery SOP.pdf')[0];
    expect(purpose?.text).toContain('delivered and handed over to customers');
    expect(purpose?.text.split('\n')).toHaveLength(1);
    const inspection = sectionsOf('Delivery SOP.pdf').find((s) => s.section.startsWith('5. '));
    expect(inspection?.text).toContain('section 3 of the Return Policy');
    const damaged = sectionsOf('Return Policy.pdf')[2];
    expect(damaged?.text).toContain('covered by this section; defects found');
  });

  it('DOCX sections have page null and keep list items as lines', () => {
    for (const file of [...parsed.keys()].filter((f) => f.endsWith('.docx'))) {
      for (const s of sectionsOf(file)) expect(s.page, file).toBeNull();
    }
    const late = sectionsOf('Credit Terms.docx').find((s) => s.section === '5. Late Payment');
    expect(late?.text.split('\n')).toHaveLength(4);
    expect(late?.text).toContain('interest of 1.5 per cent per month');
  });
});

describe('parseDocumentFile on bad input', () => {
  it('G1: a corrupt broken.pdf throws a DataError naming the file', async () => {
    const file = join(tempDir, 'broken.pdf');
    await writeFile(file, Buffer.from(Array.from({ length: 512 }, (_, i) => (i * 37) % 256)));
    const attempt = parseDocumentFile(file);
    await expect(attempt).rejects.toBeInstanceOf(DataError);
    await expect(attempt).rejects.toThrow('broken.pdf');
  });

  it('G1: a corrupt broken.docx throws a DataError naming the file', async () => {
    const file = join(tempDir, 'broken.docx');
    await writeFile(file, 'this is not a zip file');
    const attempt = parseDocumentFile(file);
    await expect(attempt).rejects.toBeInstanceOf(DataError);
    await expect(attempt).rejects.toThrow('broken.docx');
  });

  it('G1: a missing file throws a DataError naming the file', async () => {
    await expect(parseDocumentFile(join(tempDir, 'missing.pdf'))).rejects.toThrow(DataError);
  });

  it('G2: a .txt file returns null (caller skips it with a warning)', async () => {
    const file = join(tempDir, 'notes.txt');
    await writeFile(file, 'hello');
    expect(await parseDocumentFile(file)).toBeNull();
  });

  it('matches extensions in any case', async () => {
    expect(SUPPORTED_EXTENSIONS).toEqual(['.pdf', '.docx']);
    const file = join(tempDir, 'DELIVERY.PDF');
    await copyFile(join(docsDir, 'Delivery SOP.pdf'), file);
    const sections = await parseDocumentFile(file);
    expect(sections?.[0]?.document).toBe('DELIVERY.PDF');
  });
});

describe('sectionsFromPdfLines', () => {
  it('puts text before the first heading under "Page N", minus the title and version line', () => {
    const sections = sectionsFromPdfLines(
      [
        { page: 1, text: 'Return Policy' },
        { page: 1, text: 'Sharma Building Supplies · Version 3.0 · Effective 1 April 2026' },
        { page: 1, text: 'A note before any heading.' },
        { page: 2, text: '1. Purpose' },
        { page: 2, text: 'Body.' },
      ],
      'X.pdf',
    );
    expect(sections.map((s) => [s.section, s.page, s.text])).toEqual([
      ['Page 1', 1, 'A note before any heading.'],
      ['1. Purpose', 2, 'Body.'],
    ]);
  });

  it('a numbered line out of sequence is body text, not a new section', () => {
    const sections = sectionsFromPdfLines(
      [
        { page: 1, text: '1. Purpose' },
        { page: 1, text: 'Report damage as set out in section' },
        { page: 1, text: '3. Damaged Goods of the Return Policy.' },
        { page: 1, text: '2. Scope' },
        { page: 1, text: 'Everything.' },
      ],
      'X.pdf',
    );
    expect(sections.map((s) => s.section)).toEqual(['1. Purpose', '2. Scope']);
  });
});

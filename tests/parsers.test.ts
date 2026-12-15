/**
 * Parses the real committed documents, exactly as ingest will (PRD §6.1 ING-1, ING-2, ING-7).
 */
import { copyFile, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { Document, HeadingLevel, Packer, Paragraph } from 'docx';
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

/** Section names of the committed documents, captured before the heading rules were widened. */
const EXPECTED_SECTIONS: Record<string, string[]> = {
  'Company Overview.docx': [
    '1. About Us',
    '2. What We Sell',
    '3. Locations',
    '4. Sales Team',
    '5. Working Hours and Contact',
    '6. Customers We Serve',
  ],
  'Credit Terms.docx': [
    '1. Purpose',
    '2. Eligibility and Application',
    '3. Credit Period',
    '4. Credit Limits',
    '5. Late Payment',
    '6. Payment Methods',
    '7. Disputed Invoices',
  ],
  'Delivery SOP.pdf': [
    '1. Purpose and Scope',
    '2. Order Confirmation and Delivery Timelines',
    '3. Loading and Vehicle Checks',
    '4. Unloading at Site',
    '5. Inspection on Receipt and Delivery Challan',
    '6. Failed or Rescheduled Deliveries',
    '7. Proof of Delivery',
  ],
  'HR Leave Policy.docx': [
    '1. Scope',
    '2. Leave Year and Eligibility',
    '3. Earned Leave',
    '4. Casual Leave',
    '5. Sick Leave',
    '6. Public Holidays',
    '7. Maternity and Paternity Leave',
    '8. Applying for Leave',
  ],
  'Price List.pdf': [
    '1. About This Price List',
    '2. Cement',
    '3. TMT Steel Bars',
    '4. Tiles',
    '5. Tile Adhesives and Accessories',
    '6. Delivery and Handling Charges',
  ],
  'Return Policy.pdf': [
    '1. Purpose and Scope',
    '2. Standard Returns',
    '3. Damaged or Broken Goods on Delivery',
    '4. Non-returnable Items',
    '5. How to Request a Return',
    '6. Refunds and Credit Notes',
  ],
  'Site Safety and Material Handling.pdf': [
    '1. Purpose',
    '2. Personal Protective Equipment',
    '3. Storing Cement',
    '4. Handling and Storing Steel',
    '5. Handling and Storing Tiles',
    '6. Vehicle Movement in the Yard',
    '7. Incident Reporting',
  ],
  'Warranty and Quality Claims.docx': [
    '1. Scope',
    '2. Tiles: Manufacturing Defects After Installation',
    '3. Cement: Quality Complaints',
    '4. TMT Steel: Quality Certificates and Claims',
    '5. What Is Not Covered',
    '6. How to Raise a Claim',
  ],
};

describe('parseDocumentFile on the real documents', () => {
  it('ING-2: regression: the 8 documents still give exactly 53 sections with the same names', () => {
    const actual = Object.fromEntries(
      [...parsed].map(([file, sections]) => [file, sections.map((s) => s.section)]),
    );
    expect(actual).toEqual(EXPECTED_SECTIONS);
    expect([...parsed.values()].flat()).toHaveLength(53);
  });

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

describe('sectionsFromPdfLines heading rules', () => {
  const pdfLines = (texts: string[], page = 1) => texts.map((text) => ({ page, text }));

  it('ING-2: "2.1"-style sub-headings start their own section inside their parent, in sequence', () => {
    const sections = sectionsFromPdfLines(
      pdfLines([
        'Delivery Charges',
        '1. Purpose',
        'Body.',
        '2. Charges',
        'Charges depend on distance.',
        '2.1 Delivery Within City Limits',
        'Rs 500 per trip.',
        '2.2. Unloading',
        'Free for orders above Rs 50,000.',
        '3.1 Stray Reference To Another Section.',
        '2.4 Out Of Sequence.',
        '3. Contact',
        'Call the office.',
      ]),
      'X.pdf',
    );
    expect(sections.map((s) => s.section)).toEqual([
      '1. Purpose',
      '2. Charges',
      '2.1 Delivery Within City Limits',
      '2.2. Unloading',
      '3. Contact',
    ]);
    expect(sections[3]?.text).toBe(
      'Free for orders above Rs 50,000.\n3.1 Stray Reference To Another Section.\n2.4 Out Of Sequence.',
    );
  });

  it('ING-2: with no numbered headings, short ALL-CAPS lines become headings', () => {
    const sections = sectionsFromPdfLines(
      [
        { page: 1, text: 'RETURN POLICY' },
        { page: 1, text: 'Sharma Building Supplies · Version 3.0 · Effective 1 April 2026' },
        { page: 1, text: 'A note before any heading.' },
        { page: 1, text: 'PURPOSE & SCOPE' },
        { page: 1, text: 'This policy covers returns.' },
        { page: 1, text: 'OPC 53 GRADE CEMENT 420.00' },
        { page: 2, text: 'RETURN POLICY' },
        { page: 2, text: 'DAMAGED GOODS' },
        { page: 2, text: 'Report damage within 48 hours.' },
      ],
      'X.pdf',
    );
    expect(sections.map((s) => [s.section, s.page, s.text])).toEqual([
      ['Page 1', 1, 'A note before any heading.'],
      ['PURPOSE & SCOPE', 1, 'This policy covers returns.\nOPC 53 GRADE CEMENT 420.00'],
      ['DAMAGED GOODS', 2, 'Report damage within 48 hours.'],
    ]);
  });

  it('ING-2: ALL-CAPS lines do not split a file that has numbered headings', () => {
    const sections = sectionsFromPdfLines(
      pdfLines([
        'Return Policy',
        '1. Purpose',
        'NOTE',
        'Body.',
        'IMPORTANT RULES',
        '2. Scope',
        'All.',
      ]),
      'X.pdf',
    );
    expect(sections.map((s) => [s.section, s.text])).toEqual([
      ['1. Purpose', 'NOTE\nBody.\nIMPORTANT RULES'],
      ['2. Scope', 'All.'],
    ]);
  });
});

type DocxLine = [level: 1 | 2 | 3 | null, text: string];

const HEADINGS = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
} as const;

/** Writes a small Word file (Word heading styles, like the sample-data writer) and parses it. */
async function parseDocxLines(name: string, lines: DocxLine[]): Promise<ParsedSection[]> {
  const children = lines.map(([level, text]) =>
    level === null ? new Paragraph({ text }) : new Paragraph({ text, heading: HEADINGS[level] }),
  );
  const file = join(tempDir, name);
  await writeFile(file, await Packer.toBuffer(new Document({ sections: [{ children }] })));
  const sections = await parseDocumentFile(file);
  if (!sections) throw new Error(`${name} was not parsed`);
  return sections;
}

describe('parseDocx heading levels', () => {
  it('ING-1: a Word file whose sections are Heading 1 is split at each Heading 1', async () => {
    const sections = await parseDocxLines('heading1.docx', [
      [null, 'Sharma Building Supplies · Version 1.0 · Effective 1 April 2026'],
      [1, 'Purpose'],
      [null, 'Why this policy exists.'],
      [2, 'Background'],
      [null, 'Some history.'],
      [1, 'Scope'],
      [null, 'Who it covers.'],
    ]);
    expect(sections.map((s) => [s.section, s.page, s.text])).toEqual([
      ['Purpose', null, 'Why this policy exists.\nBackground\nSome history.'],
      ['Scope', null, 'Who it covers.'],
    ]);
  });

  it('ING-1: a Word file whose sections are Heading 3 is split at each Heading 3; the title is left out', async () => {
    const sections = await parseDocxLines('heading3.docx', [
      [1, 'Leave Rules'],
      [null, 'Read this first.'],
      [3, 'Earned Leave'],
      [null, '18 days a year.'],
      [3, 'Sick Leave'],
      [null, '12 days a year.'],
    ]);
    expect(sections.map((s) => [s.section, s.text])).toEqual([
      ['Introduction', 'Read this first.'],
      ['Earned Leave', '18 days a year.'],
      ['Sick Leave', '12 days a year.'],
    ]);
  });

  it('ING-1: with Heading 2 sections, a Heading 3 stays inside its section as a line of text', async () => {
    const sections = await parseDocxLines('heading2-with-3.docx', [
      [1, 'Credit Terms'],
      [2, '1. Purpose'],
      [null, 'Sets out credit rules.'],
      [3, 'Who this covers'],
      [null, 'All trade customers.'],
      [2, '2. Credit Period'],
      [null, '30 days.'],
    ]);
    expect(sections.map((s) => [s.section, s.text])).toEqual([
      ['1. Purpose', 'Sets out credit rules.\nWho this covers\nAll trade customers.'],
      ['2. Credit Period', '30 days.'],
    ]);
  });

  it('ING-1: Heading 1 sections with several Heading 2 subsections (no title) split at Heading 1', async () => {
    const sections = await parseDocxLines('heading1-with-2s.docx', [
      [1, '1. Purpose'],
      [null, 'Why this exists.'],
      [1, '2. Charges'],
      [2, '2.1 City'],
      [null, 'Free within city limits.'],
      [2, '2.2 Outside'],
      [null, 'Charged per km.'],
      [1, '3. Contact'],
      [null, 'Call the branch.'],
    ]);
    expect(sections.map((s) => [s.section, s.text])).toEqual([
      ['1. Purpose', 'Why this exists.'],
      ['2. Charges', '2.1 City\nFree within city limits.\n2.2 Outside\nCharged per km.'],
      ['3. Contact', 'Call the branch.'],
    ]);
  });

  it('ING-1: with only a title heading, the text is kept under "Introduction"', async () => {
    const sections = await parseDocxLines('title-only.docx', [
      [1, 'Notes'],
      [null, 'One paragraph.'],
      [null, 'Another paragraph.'],
    ]);
    expect(sections.map((s) => [s.section, s.text])).toEqual([
      ['Introduction', 'One paragraph.\nAnother paragraph.'],
    ]);
  });
});

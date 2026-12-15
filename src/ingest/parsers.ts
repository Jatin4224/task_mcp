/**
 * Turns a company document (PDF or Word) into numbered sections, ready for the chunker.
 *
 * Rules (PRD §6.1 ING-1, ING-2, ING-7). Each section keeps its heading, so answers can cite it.
 *
 * PDF headings (simple rules on each line, no layout or font information):
 * - Main rule: a numbered line such as "3. Damaged or Broken Goods on Delivery" (≤ 100
 *   characters), and only the next number in sequence (1, 2, 3 …), so a wrapped body line
 *   that happens to start with "3. Something" doesn't split a section.
 * - Sub-headings: "3.1 Something" (or "3.1. Something", ≤ 100 characters) starts its own
 *   section only inside section 3 and only in sequence (3.1, 3.2 …).
 * - ALL-CAPS fallback, used only when the file has no "1. …" heading at all: a short line
 *   (≤ 60 characters) with at least 2 letters, no lowercase letters, more letters than digits,
 *   and only letters, digits, spaces and & - / ' , ( ) : (so no sentence or price row) is a
 *   heading.
 *   In that mode the title (first line) is dropped wherever it repeats (a running header).
 * - Text before the first heading is kept under "Page N".
 *
 * Word headings (mammoth turns Word "Heading 1/2/3" styles into h1/h2/h3):
 * - The section level is picked per file: the highest heading level used 2 or more times
 *   (h1, then h2, then h3), else h2. A single h1 above h2 sections is then the title, and
 *   h2 subsections under h1 sections stay inside their section.
 * - A deeper heading (e.g. h3 under h2 sections) stays inside its section as a line of text.
 * - A higher heading before the first section is the title and is left out; after it, it
 *   starts a section too.
 * - Other text before the first section is kept under "Introduction".
 *
 * Both:
 * - The title and the "… · Version … · Effective …" line before section 1 are left out.
 * - The fictional-data footer ("… · Page N of M") on every PDF page is removed.
 * - A file that can't be read or isn't a valid PDF/DOCX throws a DataError naming the file;
 *   the ingest CLI logs it and moves on to the next file.
 */
import { readFile } from 'node:fs/promises';
import { basename, extname } from 'node:path';
import mammoth from 'mammoth';
import { type HTMLElement, parse as parseHtml } from 'node-html-parser';
import { extractText, getDocumentProxy } from 'unpdf';
import { DataError } from '../lib/errors.js';
import { log } from '../lib/log.js';

export interface ParsedSection {
  /** File name, e.g. 'Return Policy.pdf'. */
  document: string;
  /** Heading with its number, e.g. '3. Damaged or Broken Goods on Delivery'. */
  section: string;
  /** PDF page where the section's heading appears (1-based); null for Word files. */
  page: number | null;
  /** Section body: one line per paragraph, list item or table row. */
  text: string;
}

export const SUPPORTED_EXTENSIONS: readonly string[] = ['.pdf', '.docx'];

/** "3. Damaged or Broken Goods" (number, dot, space, capital letter). */
const HEADING = /^(\d+)\. [A-Z]/;
/** "3.1 Delivery Charges" or "3.1. Delivery Charges" (section number, sub-number). */
const SUB_HEADING = /^(\d+)\.(\d+)\.? [A-Z]/;
/** Longest line we still accept as a heading; longer ones are body text. */
const MAX_HEADING_LENGTH = 100;
/** Longest line we still accept as an ALL-CAPS heading. */
const MAX_CAPS_HEADING_LENGTH = 60;
/** Characters an ALL-CAPS heading may contain. */
const CAPS_HEADING_CHARS = /^[A-Z0-9 &\-/',():]+$/;
/** "Sharma Building Supplies · Version 3.0 · Effective 1 April 2026" */
const VERSION_LINE = /\bVersion\b.*\bEffective\b/;
const FOOTER_NOTICE = 'Fictional sample data created for the OARTH assignment';
const PAGE_OF = /\bPage \d+ of \d+\s*$/;

/** Collapses spaces and tabs (including non-breaking spaces) inside one line. */
function cleanLine(line: string): string {
  return line.replace(/[\s ]+/g, ' ').trim();
}

/** Reads the heading number if the line is a heading, otherwise null. */
function headingNumber(line: string): number | null {
  if (line.length > MAX_HEADING_LENGTH) return null;
  const match = HEADING.exec(line);
  return match?.[1] ? Number(match[1]) : null;
}

/** Reads [section number, sub-number] if the line is a "3.1 Something" heading, otherwise null. */
function subHeadingNumbers(line: string): [number, number] | null {
  if (line.length > MAX_HEADING_LENGTH) return null;
  const match = SUB_HEADING.exec(line);
  return match?.[1] && match[2] ? [Number(match[1]), Number(match[2])] : null;
}

/** "SAFETY RULES", "TILES & ADHESIVES": a short ALL-CAPS line, not a table row or a sentence. */
function isCapsHeading(line: string): boolean {
  if (line.length > MAX_CAPS_HEADING_LENGTH || !CAPS_HEADING_CHARS.test(line)) return false;
  const letters = line.match(/[A-Z]/g)?.length ?? 0;
  const digits = line.match(/\d/g)?.length ?? 0;
  return letters >= 2 && letters > digits;
}

/**
 * PDF text comes back with prose wrapped at the page width. A line is glued back onto the
 * one before it when the line before doesn't end a sentence (. : ! ?) and either this line
 * starts with a lowercase letter ("within 48 / hours") or the line before ends with one
 * ("set out in section 3 of the / Return Policy"). Table rows end with a price and list
 * items end with a full stop, so they stay one per line.
 */
function joinWrappedLines(lines: string[]): string {
  const out: string[] = [];
  for (const line of lines) {
    const previous = out[out.length - 1];
    const wrapped =
      previous !== undefined &&
      !/[.:!?]$/.test(previous) &&
      (/^[a-z]/.test(line) || /[a-z]$/.test(previous));
    if (wrapped) out[out.length - 1] = `${previous} ${line}`;
    else out.push(line);
  }
  return out.join('\n');
}

interface PdfLine {
  page: number;
  text: string;
}

/** Groups PDF lines into sections. Exported for unit tests; use parsePdf in real code. */
export function sectionsFromPdfLines(lines: PdfLine[], document: string): ParsedSection[] {
  const sections: { section: string; page: number; lines: string[] }[] = [];
  // Content before the first heading: kept per page as "Page N" (PRD risk table),
  // except the title and the version line, which are left out.
  let seenHeading = false;
  const firstLine = lines[0]?.text;
  // ALL-CAPS headings are a fallback for files with no numbered headings at all; in a
  // numbered file a caps line ("NOTE", a table header) is body text.
  const numbered = lines.some((line) => headingNumber(line.text) === 1);
  let expected = 1;
  let expectedSub = 1;

  const startsSection = (text: string): boolean => {
    if (!numbered) return isCapsHeading(text);
    // Only the next number in sequence counts as a heading, so a wrapped line that happens
    // to start with "3. Damaged" inside a paragraph doesn't split the section.
    if (headingNumber(text) === expected) {
      expected += 1;
      expectedSub = 1;
      return true;
    }
    // "3.1 …" only inside section 3, and only in sequence (3.1, 3.2 …).
    const sub = subHeadingNumbers(text);
    if (sub && expected > 1 && sub[0] === expected - 1 && sub[1] === expectedSub) {
      expectedSub += 1;
      return true;
    }
    return false;
  };

  for (const { page, text } of lines) {
    // Caps mode: the title is also the most likely running header, so drop it everywhere.
    if (!numbered && text === firstLine) continue;
    if (startsSection(text)) {
      sections.push({ section: text, page, lines: [] });
      seenHeading = true;
      continue;
    }
    if (!seenHeading) {
      if (text === firstLine || VERSION_LINE.test(text)) continue;
      const last = sections[sections.length - 1];
      if (last?.section === `Page ${page}`) last.lines.push(text);
      else sections.push({ section: `Page ${page}`, page, lines: [text] });
      continue;
    }
    sections[sections.length - 1]?.lines.push(text);
  }

  return sections.map((s) => ({
    document,
    section: s.section,
    page: s.page,
    text: joinWrappedLines(s.lines),
  }));
}

export async function parsePdf(data: Uint8Array, document: string): Promise<ParsedSection[]> {
  let pages: string[];
  try {
    // A copy, because pdf.js may take over (detach) the buffer it is given.
    // verbosity 0 = errors only: pdf.js warnings would otherwise go to the console.
    const pdf = await getDocumentProxy(new Uint8Array(data), { verbosity: 0 });
    try {
      pages = (await extractText(pdf, { mergePages: false })).text;
    } finally {
      await pdf.loadingTask.destroy();
    }
  } catch (error) {
    throw new DataError(`Could not read "${document}" as a PDF: ${errorText(error)}`);
  }

  const lines: PdfLine[] = [];
  pages.forEach((pageText, index) => {
    for (const raw of pageText.split(/\r?\n/)) {
      const text = cleanLine(raw);
      if (text === '' || text.includes(FOOTER_NOTICE) || PAGE_OF.test(text)) continue;
      lines.push({ page: index + 1, text });
    }
  });
  return sectionsFromPdfLines(lines, document);
}

/** One line per paragraph, list item or table row ("cell | cell | cell"). */
function blockLines(element: HTMLElement): string[] {
  const tag = element.tagName?.toLowerCase();
  if (tag === 'ul' || tag === 'ol') {
    return element.querySelectorAll('li').map((li) => cleanLine(li.text));
  }
  if (tag === 'table') {
    return element.querySelectorAll('tr').map((tr) =>
      tr
        .querySelectorAll('td, th')
        .map((cell) => cleanLine(cell.text))
        .join(' | '),
    );
  }
  return [cleanLine(element.text)];
}

export async function parseDocx(data: Buffer, document: string): Promise<ParsedSection[]> {
  let html: string;
  try {
    const result = await mammoth.convertToHtml({ buffer: data });
    for (const message of result.messages) {
      log.debug('mammoth message', { document, type: message.type, message: message.message });
    }
    html = result.value;
  } catch (error) {
    throw new DataError(`Could not read "${document}" as a Word file: ${errorText(error)}`);
  }

  const elements = parseHtml(html).childNodes.filter(isElement);
  const sectionLevel = docxSectionLevel(elements.map(htmlHeadingLevel));

  const sections: { section: string; lines: string[] }[] = [];
  for (const element of elements) {
    const level = htmlHeadingLevel(element);
    const current = sections[sections.length - 1];
    if (level !== null && level <= sectionLevel) {
      // Before the first section, a higher heading (h1 above h2 sections) is the title.
      if (level < sectionLevel && current === undefined) continue;
      sections.push({ section: cleanLine(element.text), lines: [] });
      continue;
    }
    // Anything else, including a deeper heading (h3 under h2), is a line of text.
    if (current === undefined) {
      // Before the first section: skip the version line; anything else is kept under
      // "Introduction" so no text is lost.
      const lines = blockLines(element).filter((l) => l !== '' && !VERSION_LINE.test(l));
      if (lines.length > 0) sections.push({ section: 'Introduction', lines });
      continue;
    }
    current.lines.push(...blockLines(element).filter((l) => l !== ''));
  }

  return sections.map((s) => ({
    document,
    section: s.section,
    page: null,
    text: s.lines.join('\n'),
  }));
}

/**
 * Reads one file and parses it by extension (.pdf / .docx, any case).
 * Returns null for any other extension; the caller logs a warning and skips it.
 */
export async function parseDocumentFile(filePath: string): Promise<ParsedSection[] | null> {
  const extension = extname(filePath).toLowerCase();
  if (!SUPPORTED_EXTENSIONS.includes(extension)) return null;

  const document = basename(filePath);
  let data: Buffer;
  try {
    data = await readFile(filePath);
  } catch (error) {
    throw new DataError(`Could not read "${document}": ${errorText(error)}`);
  }
  return extension === '.pdf' ? parsePdf(data, document) : parseDocx(data, document);
}

/** 1 for h1 … 6 for h6; null for anything that isn't a heading. */
function htmlHeadingLevel(element: HTMLElement): number | null {
  const match = /^h([1-6])$/i.exec(element.tagName ?? '');
  return match?.[1] ? Number(match[1]) : null;
}

/**
 * Which heading level starts a section in one Word file: the highest level used 2 or more
 * times (h1, then h2, then h3), else h2. A lone h1 above h2 sections is the title.
 */
function docxSectionLevel(headingLevels: readonly (number | null)[]): number {
  for (const level of [1, 2, 3]) {
    if (headingLevels.filter((l) => l === level).length >= 2) return level;
  }
  return 2;
}

function isElement(node: unknown): node is HTMLElement {
  return typeof (node as HTMLElement).tagName === 'string';
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

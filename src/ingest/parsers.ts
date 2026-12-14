/**
 * Turns a company document (PDF or Word) into numbered sections, ready for the chunker.
 *
 * Rules (PRD §6.1 ING-1, ING-2, ING-7):
 * - A section starts at a numbered heading such as "3. Damaged or Broken Goods on Delivery"
 *   and keeps its number, so answers can cite it.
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
/** Longest line we still accept as a heading; longer ones are body text. */
const MAX_HEADING_LENGTH = 100;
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
  let expected = 1;
  // Content before the first heading: kept per page as "Page N" (PRD risk table),
  // except the title and the version line, which are left out.
  let seenHeading = false;
  const firstLine = lines[0]?.text;

  for (const { page, text } of lines) {
    const number = headingNumber(text);
    // Only the next number in sequence counts as a heading, so a wrapped line that happens
    // to start with "3. Damaged" inside a paragraph doesn't split the section.
    if (number === expected) {
      sections.push({ section: text, page, lines: [] });
      expected += 1;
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

  const sections: { section: string; lines: string[] }[] = [];
  for (const element of parseHtml(html).childNodes) {
    if (!isElement(element)) continue;
    const tag = element.tagName.toLowerCase();
    if (tag === 'h2') {
      // Word "Heading 2" = a numbered section heading.
      sections.push({ section: cleanLine(element.text), lines: [] });
      continue;
    }
    const current = sections[sections.length - 1];
    if (current === undefined) {
      // Before the first section: skip the title (h1) and the version line; anything else
      // is kept under "Introduction" so no text is lost.
      if (tag === 'h1') continue;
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

function isElement(node: unknown): node is HTMLElement {
  return typeof (node as HTMLElement).tagName === 'string';
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

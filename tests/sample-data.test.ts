/**
 * Checks the committed sample data itself (TEST_CASES §G2: G6–G11, plus Q21/Q22/Q33).
 * Reads the real files from data/, exactly as a reviewer would get them.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'csv-parse/sync';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import { beforeAll, describe, expect, it } from 'vitest';
import { addDays, daysBetween, isValidIsoDate } from '../src/lib/dates.js';
import { PROJECT_ROOT } from '../src/lib/paths.js';

const companyDir = join(PROJECT_ROOT, 'data', 'sharma-building-supplies');
const docsDir = join(companyDir, 'docs');
const DEMO_AS_OF = '2026-12-14';
const NOTICE = 'Fictional sample data created for the OARTH assignment';

interface CustomerRow {
  name: string;
  city: string;
  credit_limit: string;
  salesperson: string;
  credit_days: string;
}
interface InvoiceRow {
  invoice_no: string;
  customer: string;
  date: string;
  amount: string;
  due_date: string;
  paid: string;
}

let customers: CustomerRow[];
let invoices: InvoiceRow[];
/** File name → plain text (PDF via unpdf, DOCX via mammoth). */
const texts = new Map<string, string>();
/** DOCX file name → the h2 headings mammoth sees. */
const docxHeadings = new Map<string, string[]>();

const toPaise = (amount: string) => Math.round(Number(amount) * 100);

beforeAll(async () => {
  customers = parse(await readFile(join(companyDir, 'customers.csv')), { columns: true });
  invoices = parse(await readFile(join(companyDir, 'invoices.csv')), { columns: true });

  for (const file of await readdir(docsDir)) {
    const path = join(docsDir, file);
    if (file.endsWith('.pdf')) {
      const pdf = await getDocumentProxy(new Uint8Array(await readFile(path)));
      const { text } = await extractText(pdf, { mergePages: true });
      texts.set(file, text);
    } else if (file.endsWith('.docx')) {
      texts.set(file, (await mammoth.extractRawText({ path })).value);
      const html = (await mammoth.convertToHtml({ path })).value;
      docxHeadings.set(
        file,
        [...html.matchAll(/<h2>(.*?)<\/h2>/g)].map((m) => m[1] ?? ''),
      );
    }
  }
});

describe('documents', () => {
  it('has the 8 agreed documents, 4 PDF and 4 Word (Q19)', () => {
    expect([...texts.keys()].sort()).toEqual([
      'Company Overview.docx',
      'Credit Terms.docx',
      'Delivery SOP.pdf',
      'HR Leave Policy.docx',
      'Price List.pdf',
      'Return Policy.pdf',
      'Site Safety and Material Handling.pdf',
      'Warranty and Quality Claims.docx',
    ]);
  });

  it('G6: no document mentions profit, margin, cost price or revenue (Q23)', () => {
    for (const [file, text] of texts) {
      expect(text, file).not.toMatch(/profit|margin|cost price|revenue/i);
    }
  });

  it('G10: every Word document uses numbered Heading 2 sections (Q25)', () => {
    for (const [file, headings] of docxHeadings) {
      expect(headings.length, file).toBeGreaterThanOrEqual(5);
      headings.forEach((heading, i) => {
        expect(heading, file).toMatch(new RegExp(`^${i + 1}\\. \\S`));
      });
    }
  });

  it('G10: every PDF has numbered sections and the fictional notice on each page (Q25, Q26)', () => {
    for (const [file, text] of texts) {
      if (!file.endsWith('.pdf')) continue;
      expect(text, file).toMatch(/^1\. \S/m);
      expect(text, file).toMatch(/^2\. \S/m);
      const pages = text.match(/Page \d+ of (\d+)/);
      const pageCount = Number(pages?.[1] ?? 0);
      expect(text.split(NOTICE).length - 1, file).toBe(pageCount);
    }
  });

  it('G11: the price list is exclusive of GST and states no GST rate (Q35)', () => {
    const text = texts.get('Price List.pdf') ?? '';
    expect(text).toMatch(/exclusive of GST/);
    expect(text).not.toMatch(/\d+(\.\d+)?\s*(%|per cent)/);
    expect(text).toMatch(/Shakti OPC 53 Grade Cement\s+50 kg bag\s+420\.00/);
  });

  it('Q24: damage on delivery and defects after installation live in different documents', () => {
    const returns = texts.get('Return Policy.pdf') ?? '';
    const warranty = texts.get('Warranty and Quality Claims.docx') ?? '';
    expect(returns).toMatch(/3\. Damaged or Broken Goods on Delivery/);
    expect(returns).toMatch(/within 48\s+hours of delivery/);
    expect(warranty).toMatch(/after installation/i);
    expect(warranty).toMatch(/12 months/);
  });

  it('Q33: the Credit Terms document states the same 30 and 45 day periods as the data', () => {
    const terms = texts.get('Credit Terms.docx') ?? '';
    expect(terms).toMatch(/standard credit period is 30 days/);
    expect(terms).toMatch(/45 days/);
  });

  it('lists every salesperson from customers.csv in the Company Overview', () => {
    const overview = texts.get('Company Overview.docx') ?? '';
    for (const person of new Set(customers.map((c) => c.salesperson))) {
      expect(overview).toContain(person);
    }
  });
});

describe('customers.csv', () => {
  it('has about 25 customers with unique names (Q21)', () => {
    expect(customers).toHaveLength(25);
    expect(new Set(customers.map((c) => c.name)).size).toBe(25);
  });

  it('uses the agreed cities, credit periods and 3–4 salespeople (Q22, Q33)', () => {
    const cities = new Set(['Jaipur', 'Ajmer', 'Kota', 'Udaipur', 'Gurugram', 'Delhi']);
    for (const c of customers) {
      expect(cities.has(c.city), c.city).toBe(true);
      expect(['30', '45']).toContain(c.credit_days);
      expect(Number(c.credit_limit)).toBeGreaterThan(0);
    }
    const people = new Set(customers.map((c) => c.salesperson)).size;
    expect(people).toBeGreaterThanOrEqual(3);
    expect(people).toBeLessThanOrEqual(4);
  });
});

describe('invoices.csv', () => {
  it('has about 150 invoices with unique numbers, valid dates and amounts', () => {
    expect(invoices.length).toBeGreaterThanOrEqual(140);
    expect(invoices.length).toBeLessThanOrEqual(160);
    expect(new Set(invoices.map((i) => i.invoice_no)).size).toBe(invoices.length);
    for (const inv of invoices) {
      expect(isValidIsoDate(inv.date), inv.invoice_no).toBe(true);
      expect(isValidIsoDate(inv.due_date), inv.invoice_no).toBe(true);
      expect(inv.amount, inv.invoice_no).toMatch(/^\d+\.\d{2}$/);
      expect(['yes', 'no']).toContain(inv.paid);
      expect(inv.date >= '2026-01-01' && inv.date <= '2026-12-10', inv.invoice_no).toBe(true);
    }
  });

  it('G9: every invoice belongs to a known customer', () => {
    const names = new Set(customers.map((c) => c.name));
    for (const inv of invoices) expect(names.has(inv.customer), inv.customer).toBe(true);
  });

  it("G8: every due date is the invoice date plus that customer's credit days (Q33)", () => {
    const creditDays = new Map(customers.map((c) => [c.name, Number(c.credit_days)]));
    for (const inv of invoices) {
      expect(inv.due_date, inv.invoice_no).toBe(
        addDays(inv.date, creditDays.get(inv.customer) ?? 0),
      );
    }
  });

  it('has 15–20% unpaid invoices (Q21)', () => {
    const share = invoices.filter((i) => i.paid === 'no').length / invoices.length;
    expect(share).toBeGreaterThanOrEqual(0.15);
    expect(share).toBeLessThanOrEqual(0.2);
  });

  it('G7: on 2026-12-14, 4–6 customers are more than 30 days overdue with one clear top', () => {
    const totals = new Map<string, number>();
    for (const inv of invoices) {
      if (inv.paid === 'no' && daysBetween(inv.due_date, DEMO_AS_OF) > 30) {
        totals.set(inv.customer, (totals.get(inv.customer) ?? 0) + toPaise(inv.amount));
      }
    }
    expect(totals.size).toBeGreaterThanOrEqual(4);
    expect(totals.size).toBeLessThanOrEqual(6);

    const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    expect(ranked[0]?.[0]).toBe('Shree Ganesh Constructions');
    expect(ranked[0]?.[1]).toBe(41235000); // Rs. 4,12,350.00
    expect((ranked[0]?.[1] ?? 0) > (ranked[1]?.[1] ?? 0)).toBe(true);
  });

  it('marks paid every invoice that was due before 2026-12-14 and is not deliberately overdue', () => {
    const unpaidPastDue = invoices.filter((i) => i.paid === 'no' && i.due_date < DEMO_AS_OF);
    expect(unpaidPastDue).toHaveLength(12); // 9 more than 30 days + 3 within 1–30 days
  });
});

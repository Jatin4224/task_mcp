/**
 * Invoice records (invoices.csv) and the overdue report behind `get_overdue_invoices`.
 *
 * Glossary rules applied here:
 * - Overdue invoice: unpaid and due before the As-of date (due on the As-of date is not overdue).
 * - Days overdue: whole days from the due date to the As-of date.
 * - More than N days overdue: Days overdue strictly greater than N.
 * - Top overdue customer: highest total; a tie goes to the most Days overdue.
 * All money is integer paise until it is formatted for output.
 */
import { z } from 'zod';
import { daysBetween, isValidIsoDate } from '../lib/dates.js';
import { ValidationError } from '../lib/errors.js';
import { log } from '../lib/log.js';
import { formatInr, parseRupeesToPaise, sumPaise } from '../lib/money.js';
import type { CompanyPaths } from '../tenancy.js';
import { readCsvRows } from './csv.js';
import { type Customer, loadCustomers, normaliseName } from './customers.js';

export interface Invoice {
  invoiceNo: string;
  customer: string;
  date: string;
  amountPaise: number;
  dueDate: string;
  paid: boolean;
}

export interface InvoicesLoad {
  invoices: Invoice[];
  /** Rows that failed validation (or repeated an invoice number) and were left out. */
  skippedRows: number;
}

export interface OverdueInvoiceLine {
  invoice_no: string;
  amount: string;
  due_date: string;
  days_overdue: number;
}

export interface OverdueCustomer {
  customer: string;
  city: string;
  salesperson: string;
  credit_limit: string;
  total_overdue: string;
  max_days_overdue: number;
  invoices: OverdueInvoiceLine[];
}

/** The output of `get_overdue_invoices` (PRD §6.2 Tool 2). */
export interface OverdueReport {
  company: string;
  as_of: string;
  min_days_overdue: number;
  customer_count: number;
  invoice_count: number;
  grand_total: string;
  /** The Top overdue customer's name, or null when nothing is overdue. */
  top_overdue_customer: string | null;
  customers: OverdueCustomer[];
  /** Rows in customers.csv and invoices.csv that couldn't be read and were left out. */
  skipped_rows: number;
  message?: string;
}

export const MAX_MIN_DAYS_OVERDUE = 3650;
const UNKNOWN = 'unknown';
const COLUMNS = ['invoice_no', 'customer', 'date', 'amount', 'due_date', 'paid'] as const;

const isoDate = z.string().refine(isValidIsoDate, 'must be a real date in YYYY-MM-DD format');

const invoiceRow = z.object({
  invoice_no: z.string().trim().min(1),
  customer: z.string().trim().min(1),
  date: isoDate,
  amount: z.string().transform((text, ctx) => {
    try {
      return parseRupeesToPaise(text);
    } catch {
      ctx.addIssue({ code: 'custom', message: `"${text}" is not a valid amount` });
      return z.NEVER;
    }
  }),
  due_date: isoDate,
  paid: z
    .string()
    .transform((text) => text.trim().toLowerCase())
    .pipe(z.enum(['yes', 'no']))
    .transform((text) => text === 'yes'),
});

export async function loadInvoices(paths: CompanyPaths): Promise<InvoicesLoad> {
  const { rows, badRows } = await readCsvRows(paths.invoicesCsv, 'invoice data', COLUMNS);

  const invoices: Invoice[] = [];
  const seen = new Set<string>();
  let skippedRows = badRows;

  for (const { row, values } of rows) {
    const parsed = invoiceRow.safeParse(values);
    if (!parsed.success) {
      skippedRows += 1;
      log.warn('Skipped a bad row in the invoice data', {
        row,
        problems: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      });
      continue;
    }

    const { invoice_no, customer, date, amount, due_date, paid } = parsed.data;
    if (seen.has(invoice_no)) {
      // Counting the same invoice twice would overstate what is owed; keep the first.
      skippedRows += 1;
      log.warn('Skipped a repeated invoice number in the invoice data', { row, invoice_no });
      continue;
    }
    seen.add(invoice_no);
    invoices.push({
      invoiceNo: invoice_no,
      customer: customer.replace(/\s+/g, ' '),
      date,
      amountPaise: amount,
      dueDate: due_date,
      paid,
    });
  }

  if (skippedRows > 0) log.warn(`Invoice data: ${skippedRows} row(s) skipped`);
  return { invoices, skippedRows };
}

/** Throws ValidationError unless min_days_overdue is a whole number from 0 to 3650. */
export function assertMinDaysOverdue(value: unknown): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ValidationError(
      `min_days_overdue must be a number (a whole number from 0 to ${MAX_MIN_DAYS_OVERDUE}).`,
    );
  }
  if (!Number.isInteger(value)) {
    throw new ValidationError(
      `min_days_overdue must be a whole number from 0 to ${MAX_MIN_DAYS_OVERDUE}; got ${value}.`,
    );
  }
  if (value < 0 || value > MAX_MIN_DAYS_OVERDUE) {
    throw new ValidationError(
      `min_days_overdue must be between 0 and ${MAX_MIN_DAYS_OVERDUE}; got ${value}.`,
    );
  }
}

function assertAsOf(asOf: string): void {
  if (!isValidIsoDate(asOf)) {
    throw new ValidationError(`The As-of date "${asOf}" is not a real date in YYYY-MM-DD format.`);
  }
}

interface Group {
  customer: string;
  details: Customer | undefined;
  lines: { invoice: Invoice; daysOverdue: number }[];
  totalPaise: number;
  maxDaysOverdue: number;
}

/** Pure calculation of the overdue report from already-loaded records. */
export function computeOverdue(args: {
  companyId: string;
  asOf: string;
  minDaysOverdue: number;
  invoices: readonly Invoice[];
  customers: readonly Customer[];
  skippedRows: number;
}): OverdueReport {
  const { companyId, asOf, minDaysOverdue, invoices, customers, skippedRows } = args;
  assertMinDaysOverdue(minDaysOverdue);
  assertAsOf(asOf);

  const byName = new Map(customers.map((customer) => [normaliseName(customer.name), customer]));
  const groups = new Map<string, Group>();
  const kept: Invoice[] = [];

  for (const invoice of invoices) {
    if (invoice.paid) continue;
    const daysOverdue = daysBetween(invoice.dueDate, asOf);
    if (daysOverdue <= 0) continue; // due on or after the As-of date: not an Overdue invoice
    if (daysOverdue <= minDaysOverdue) continue; // "more than N" is strict

    kept.push(invoice);
    const key = normaliseName(invoice.customer);
    let group = groups.get(key);
    if (!group) {
      const details = byName.get(key);
      group = {
        customer: details?.name ?? invoice.customer,
        details,
        lines: [],
        totalPaise: 0,
        maxDaysOverdue: 0,
      };
      groups.set(key, group);
    }
    group.lines.push({ invoice, daysOverdue });
    group.maxDaysOverdue = Math.max(group.maxDaysOverdue, daysOverdue);
  }
  // Each customer's total comes from its own lines, after grouping, so the cross-check below
  // compares two independent sums: per customer (grouped lines) and over every kept invoice.
  for (const group of groups.values()) {
    group.totalPaise = sumPaise(group.lines.map(({ invoice }) => invoice.amountPaise));
  }

  const sorted = [...groups.values()].sort(
    (a, b) =>
      b.totalPaise - a.totalPaise ||
      b.maxDaysOverdue - a.maxDaysOverdue ||
      a.customer.localeCompare(b.customer, 'en'),
  );

  for (const group of sorted) {
    if (!group.details) {
      log.warn('An invoice customer is not in the customer data; city and salesperson unknown', {
        customer: group.customer,
      });
    }
  }

  const grandTotalPaise = sumPaise(sorted.map((group) => group.totalPaise));
  const invoiceTotalPaise = sumPaise(kept.map((invoice) => invoice.amountPaise));
  if (grandTotalPaise !== invoiceTotalPaise) {
    // Fires if grouping ever drops or repeats an invoice; refuse to report a total that doesn't add up.
    throw new Error(
      `Overdue grand total mismatch: customers ${grandTotalPaise} vs invoices ${invoiceTotalPaise} paise`,
    );
  }

  const report: OverdueReport = {
    company: companyId,
    as_of: asOf,
    min_days_overdue: minDaysOverdue,
    customer_count: sorted.length,
    invoice_count: kept.length,
    grand_total: formatInr(grandTotalPaise),
    top_overdue_customer: sorted[0]?.customer ?? null,
    customers: sorted.map((group) => ({
      customer: group.customer,
      city: group.details?.city ?? UNKNOWN,
      salesperson: group.details?.salesperson ?? UNKNOWN,
      credit_limit: group.details ? formatInr(group.details.creditLimitPaise) : UNKNOWN,
      total_overdue: formatInr(group.totalPaise),
      max_days_overdue: group.maxDaysOverdue,
      invoices: group.lines
        .sort(
          (a, b) =>
            b.daysOverdue - a.daysOverdue ||
            a.invoice.invoiceNo.localeCompare(b.invoice.invoiceNo, 'en'),
        )
        .map(({ invoice, daysOverdue }) => ({
          invoice_no: invoice.invoiceNo,
          amount: formatInr(invoice.amountPaise),
          due_date: invoice.dueDate,
          days_overdue: daysOverdue,
        })),
    })),
    skipped_rows: skippedRows,
  };

  const notes: string[] = [];
  if (sorted.length === 0) {
    notes.push(
      minDaysOverdue === 0
        ? `No invoices are overdue as of ${asOf}.`
        : `No invoices are more than ${minDaysOverdue} days overdue as of ${asOf}.`,
    );
  }
  if (skippedRows > 0) {
    notes.push(
      `${skippedRows} row(s) in the customer/invoice files were skipped (unreadable or duplicate) and left out of the totals.`,
    );
  }
  if (notes.length > 0) report.message = notes.join(' ');
  return report;
}

/** Loads the company's records and builds the overdue report as of `asOf`. */
export async function getOverdueReport(
  paths: CompanyPaths,
  asOf: string,
  minDaysOverdue: number,
): Promise<OverdueReport> {
  assertMinDaysOverdue(minDaysOverdue);
  assertAsOf(asOf);
  const [customerLoad, invoiceLoad] = await Promise.all([
    loadCustomers(paths),
    loadInvoices(paths),
  ]);
  return computeOverdue({
    companyId: paths.companyId,
    asOf,
    minDaysOverdue,
    invoices: invoiceLoad.invoices,
    customers: customerLoad.customers,
    skippedRows: customerLoad.skippedRows + invoiceLoad.skippedRows,
  });
}

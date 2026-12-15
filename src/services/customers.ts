/**
 * Customer records (customers.csv): loading, validating and finding a Customer by name.
 */
import { distance } from 'fastest-levenshtein';
import { z } from 'zod';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { log } from '../lib/log.js';
import { parseRupeesToPaise } from '../lib/money.js';
import type { CompanyPaths } from '../tenancy.js';
import { readCsvRows } from './csv.js';

export interface Customer {
  name: string;
  city: string;
  creditLimitPaise: number;
  salesperson: string;
  creditDays: number;
}

export interface CustomersLoad {
  customers: Customer[];
  /** Rows that failed validation (or repeated a name) and were left out. */
  skippedRows: number;
}

const COLUMNS = ['name', 'city', 'credit_limit', 'salesperson', 'credit_days'] as const;

const rupees = z.string().transform((text, ctx) => {
  try {
    return parseRupeesToPaise(text);
  } catch {
    ctx.addIssue({ code: 'custom', message: `"${text}" is not a valid amount` });
    return z.NEVER;
  }
});

const customerRow = z.object({
  name: z.string().trim().min(1),
  city: z.string().trim().min(1),
  credit_limit: rupees,
  salesperson: z.string().trim().min(1),
  credit_days: z
    .string()
    .regex(/^\d{1,4}$/, 'must be a whole number of days')
    .transform(Number),
});

/** 'Beta  Builders ' → 'beta builders': how names are compared everywhere. */
export function normaliseName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export async function loadCustomers(paths: CompanyPaths): Promise<CustomersLoad> {
  const { rows, badRows } = await readCsvRows(paths.customersCsv, 'customer data', COLUMNS);

  const customers: Customer[] = [];
  const seen = new Set<string>();
  let skippedRows = badRows;

  for (const { row, values } of rows) {
    const parsed = customerRow.safeParse(values);
    if (!parsed.success) {
      skippedRows += 1;
      log.warn('Skipped a bad row in the customer data', {
        row,
        problems: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
      });
      continue;
    }

    const { name, city, credit_limit, salesperson, credit_days } = parsed.data;
    const key = normaliseName(name);
    if (seen.has(key)) {
      // Two rows for one customer would make the name ambiguous; keep the first.
      skippedRows += 1;
      log.warn('Skipped a repeated customer in the customer data', { row, name });
      continue;
    }
    seen.add(key);
    customers.push({
      name: name.replace(/\s+/g, ' '),
      city,
      creditLimitPaise: credit_limit,
      salesperson,
      creditDays: credit_days,
    });
  }

  if (skippedRows > 0) log.warn(`Customer data: ${skippedRows} row(s) skipped`);
  return { customers, skippedRows };
}

const MAX_SUGGESTIONS = 3;
const MAX_LISTED = 30;

/**
 * Finds a Customer ignoring case and extra spaces ('beta  builders' → 'Beta Builders').
 * Throws NotFoundError naming the closest customers, or listing the known ones if none is close.
 */
export function findCustomer(customers: readonly Customer[], input: string): Customer {
  const wanted = normaliseName(input);
  if (wanted === '') throw new ValidationError('Please give a customer name.');

  const exact = customers.find((customer) => normaliseName(customer.name) === wanted);
  if (exact) return exact;

  const display = input.trim().replace(/\s+/g, ' ');
  const suggestions = closestNames(customers, wanted);
  if (suggestions.length > 0) {
    throw new NotFoundError(
      `Customer "${display}" not found. Did you mean: ${suggestions.join(', ')}?`,
    );
  }

  const names = customers.map((customer) => customer.name).sort((a, b) => a.localeCompare(b, 'en'));
  if (names.length === 0) {
    throw new NotFoundError(`Customer "${display}" not found. There are no customers on record.`);
  }
  const listed = names.slice(0, MAX_LISTED).join(', ');
  const more = names.length > MAX_LISTED ? ` and ${names.length - MAX_LISTED} more` : '';
  throw new NotFoundError(`Customer "${display}" not found. Known customers: ${listed}${more}.`);
}

/**
 * Up to 3 names that look like a typo of `wanted` (small edit distance), or that contain it
 * ('shree ganesh' → 'Shree Ganesh Constructions'). Closest first.
 */
function closestNames(customers: readonly Customer[], wanted: string): string[] {
  const scored: { name: string; score: number }[] = [];
  for (const customer of customers) {
    const candidate = normaliseName(customer.name);
    const edits = distance(wanted, candidate);
    const cutoff = Math.max(2, Math.floor(Math.max(wanted.length, candidate.length) / 3));
    if (edits <= cutoff) {
      scored.push({ name: customer.name, score: edits });
    } else if (wanted.length >= 3 && candidate.includes(wanted)) {
      // A partial name is a good guess, but ranks after real near-misses.
      scored.push({ name: customer.name, score: cutoff + 1 });
    }
  }
  return scored
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name, 'en'))
    .slice(0, MAX_SUGGESTIONS)
    .map((entry) => entry.name);
}

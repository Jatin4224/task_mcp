/**
 * Money is always held as integer paise (1 rupee = 100 paise).
 *
 * Adding decimal rupees in JavaScript can drift (0.1 + 0.2 = 0.30000000000000004),
 * so amounts are converted to whole paise as soon as they are read, summed as integers,
 * and only turned back into ₹ text for display.
 */
import { DataError } from './errors.js';

/**
 * Plain digits, or comma-grouped digits (Indian 1,24,500 or Western 124,500), then an optional
 * 1–2 digit fraction. Commas may only sit between digit groups before the decimal point. The
 * grouping check is a little loose on purpose: any 2- or 3-digit group after the first.
 */
const AMOUNT = /^(\d{1,3}(,\d{2,3})*|\d+)(\.\d{1,2})?$/;

/** '1,24,500.5' | '124500.50' → 12450050. Throws DataError for anything that isn't a plain non-negative amount. */
export function parseRupeesToPaise(text: string): number {
  const trimmed = text.trim();
  if (!AMOUNT.test(trimmed)) throw new DataError(`"${text}" is not a valid amount in rupees.`);
  const cleaned = trimmed.replaceAll(',', '');

  const [whole = '0', fraction = ''] = cleaned.split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise)) throw new DataError(`"${text}" is too large.`);
  return paise;
}

const INR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** 12450050 → '₹1,24,500.50' (Indian digit grouping). */
export function formatInr(paise: number): string {
  if (!Number.isSafeInteger(paise)) throw new RangeError(`Paise must be a whole number: ${paise}`);
  return INR.format(paise / 100);
}

/** Exact sum of integer paise. */
export function sumPaise(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

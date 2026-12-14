/**
 * Money is always held as integer paise (1 rupee = 100 paise).
 *
 * Adding decimal rupees in JavaScript drifts (10000.10 + 5000.20 = 15000.300000000001),
 * so amounts are converted to whole paise as soon as they are read, summed as integers,
 * and only turned back into ₹ text for display.
 */
import { DataError } from './errors.js';

const AMOUNT = /^\d+(\.\d{1,2})?$/;

/** '1,24,500.5' | '124500.50' → 12450050. Throws DataError for anything that isn't a plain non-negative amount. */
export function parseRupeesToPaise(text: string): number {
  const cleaned = text.trim().replaceAll(',', '');
  if (!AMOUNT.test(cleaned)) throw new DataError(`"${text}" is not a valid amount in rupees.`);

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

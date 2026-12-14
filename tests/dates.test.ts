import { describe, expect, it } from 'vitest';
import { isValidIsoDate, todayIso } from '../src/lib/dates.js';

describe('isValidIsoDate', () => {
  it.each([['2026-12-14'], ['2028-02-29']])('accepts %s', (value) => {
    expect(isValidIsoDate(value)).toBe(true);
  });

  it.each([
    ['2026-02-30'], // not a real day
    ['2026-02-29'], // 2026 is not a leap year
    ['2026-13-01'],
    ['14/12/2026'],
    ['2026-1-5'],
    ['tomorrow'],
    [''],
  ])('rejects %j', (value) => {
    expect(isValidIsoDate(value)).toBe(false);
  });
});

describe('todayIso', () => {
  it('formats a local date as YYYY-MM-DD', () => {
    expect(todayIso(new Date(2026, 11, 14, 23, 59))).toBe('2026-12-14');
    expect(todayIso(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05');
  });
});

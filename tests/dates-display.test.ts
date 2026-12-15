import { describe, expect, it } from 'vitest';
import { formatDisplayDate } from '../src/lib/dates.js';

describe('formatDisplayDate', () => {
  it.each([
    ['2026-12-15', 'Tue 15 Dec 2026'],
    ['2026-12-14', 'Mon 14 Dec 2026'],
    ['2026-12-05', 'Sat 5 Dec 2026'],
    ['2027-01-01', 'Fri 1 Jan 2027'],
    ['2028-02-29', 'Tue 29 Feb 2028'],
  ])('%s → %s', (iso, display) => {
    expect(formatDisplayDate(iso)).toBe(display);
  });

  it('rejects an invalid date', () => {
    expect(() => formatDisplayDate('2026-02-30')).toThrow(RangeError);
  });
});

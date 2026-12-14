import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, isValidIsoDate, todayIso } from '../src/lib/dates.js';

describe('addDays', () => {
  it('handles month and year boundaries', () => {
    expect(addDays('2026-08-17', 45)).toBe('2026-10-01');
    expect(addDays('2026-07-18', 45)).toBe('2026-09-01');
    expect(addDays('2026-12-14', 1)).toBe('2026-12-15');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('rejects an invalid date', () => {
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError);
  });
});

describe('daysBetween', () => {
  it('matches the hand-checked fixture in TEST_CASES §D', () => {
    expect(daysBetween('2026-11-14', '2026-12-14')).toBe(30);
    expect(daysBetween('2026-11-13', '2026-12-14')).toBe(31);
    expect(daysBetween('2026-10-01', '2026-12-14')).toBe(74);
    expect(daysBetween('2026-08-15', '2026-12-14')).toBe(121);
    expect(daysBetween('2026-12-14', '2026-12-14')).toBe(0);
  });

  it('is negative when the second date is earlier', () => {
    expect(daysBetween('2026-12-15', '2026-12-14')).toBe(-1);
  });
});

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

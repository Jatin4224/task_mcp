import { describe, expect, it } from 'vitest';
import { DataError } from '../src/lib/errors.js';
import { formatInr, parseRupeesToPaise, sumPaise } from '../src/lib/money.js';

describe('parseRupeesToPaise', () => {
  it.each([
    ['7500.00', 750000],
    ['10000.10', 1000010],
    ['5000.2', 500020],
    ['25000', 2500000],
    ['0.05', 5],
    [' 1,24,500.50 ', 12450050],
    ['124500.50', 12450050],
    ['124,500.50', 12450050],
    ['1,00,000', 10000000],
    ['10,00,000', 100000000],
    ['1,000,000.5', 100000050],
  ])('%j → %i paise', (text, paise) => {
    expect(parseRupeesToPaise(text)).toBe(paise);
  });

  it.each([['abc'], [''], ['-100'], ['12.345'], ['1e5'], ['₹100'], ['10.']])(
    'rejects %j (D12: bad CSV amounts)',
    (text) => {
      expect(() => parseRupeesToPaise(text)).toThrow(DataError);
    },
  );

  it.each([['1,0.5,0'], ['1,,0'], [',5'], ['5,'], ['1,00.5,0'], ['1,0'], ['12.3,4'], ['1,00.']])(
    'amount parsing: rejects %j (commas only between digit groups before the decimal point)',
    (text) => {
      expect(() => parseRupeesToPaise(text)).toThrow(DataError);
    },
  );
});

describe('sumPaise', () => {
  it('D5: adds exactly where decimal rupees would drift', () => {
    expect(0.1 + 0.2).not.toBe(0.3); // the float drift this module avoids
    expect(sumPaise([10, 20])).toBe(30); // the same sum in paise is exact
    const total = sumPaise(['10000.10', '5000.20', '25000.00'].map(parseRupeesToPaise));
    expect(total).toBe(4000030);
    expect(formatInr(total)).toBe('₹40,000.30');
  });

  it('is 0 for no values', () => {
    expect(sumPaise([])).toBe(0);
  });
});

describe('formatInr', () => {
  it.each([
    [0, '₹0.00'],
    [5, '₹0.05'],
    [4750030, '₹47,500.30'],
    [41235000, '₹4,12,350.00'],
    [1234567890, '₹1,23,45,678.90'],
  ])('%i paise → %s', (paise, text) => {
    expect(formatInr(paise)).toBe(text);
  });

  it('refuses fractional paise', () => {
    expect(() => formatInr(10.5)).toThrow(RangeError);
  });
});

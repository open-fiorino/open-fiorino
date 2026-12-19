import { describe, expect, it } from 'vitest';
import { serial } from '../../testing/xlsx.js';
import { classify, parseNumber, parseTime, rowIds, symbolOf } from './common.js';

describe('parseNumber', () => {
  it('reads both decimal marks and thousands separators', () => {
    expect(parseNumber('1 234,56')).toBe(1234.56);
    expect(parseNumber('1\u00a0234,56')).toBe(1234.56);
    expect(parseNumber('1\u202f234,56')).toBe(1234.56);
    expect(parseNumber('1.234.567,89')).toBe(1234567.89);
    expect(parseNumber('1,234,567.89')).toBe(1234567.89);
    expect(parseNumber('0,5')).toBe(0.5);
    expect(parseNumber('-1 250,00')).toBe(-1250);
    expect(parseNumber('-0.01')).toBe(-0.01);
  });

  it('passes numbers through and gives NaN for nothing or text', () => {
    expect(parseNumber(-12.345)).toBe(-12.345);
    expect(parseNumber(0)).toBe(0);
    expect(parseNumber(null)).toBeNaN();
    expect(parseNumber(undefined)).toBeNaN();
    expect(parseNumber('   ')).toBeNaN();
    expect(parseNumber('12,50 zł')).toBeNaN();
    expect(parseNumber('1.234.567')).toBeNaN();
  });
});

describe('parseTime', () => {
  it('reads spreadsheet serials as the wall clock, also on the nights the clocks change', () => {
    expect(parseTime(serial('2026-03-29T02:30:00'))).toBe('2026-03-29T02:30:00');
    expect(parseTime(serial('2026-10-25T02:30:00'))).toBe('2026-10-25T02:30:00');
    expect(parseTime(serial('2026-12-31T23:59:59'))).toBe('2026-12-31T23:59:59');
    expect(parseTime(serial('2027-01-01T00:00:00'))).toBe('2027-01-01T00:00:00');
  });

  it('refuses numbers that are not dates', () => {
    expect(parseTime(12.5)).toBeNull();
    expect(parseTime(0)).toBeNull();
    expect(parseTime(123_456)).toBeNull();
  });

  it('reads day-first and year-first text and refuses impossible days', () => {
    expect(parseTime('5.1.2026')).toBe('2026-01-05T00:00:00');
    expect(parseTime('31/12/2026 23:59:59')).toBe('2026-12-31T23:59:59');
    expect(parseTime('2026/03/29 02:30')).toBe('2026-03-29T02:30:00');
    expect(parseTime('2026-10-25T02:30:00+01:00')).toBe('2026-10-25T02:30:00');
    expect(parseTime('2026-01-05 9:05:00')).toBe('2026-01-05T09:05:00');
    expect(parseTime('29.02.2026')).toBeNull();
    expect(parseTime('29.02.2028')).toBe('2028-02-29T00:00:00');
    expect(parseTime('2026-01-05 24:00')).toBeNull();
    expect(parseTime('jutro')).toBeNull();
    expect(parseTime(null)).toBeNull();
    expect(parseTime(undefined)).toBeNull();
  });
});

describe('classify', () => {
  it('names the kind of an operation in Polish or English', () => {
    const kinds = [
      ['Purchase', -1],
      ['K', -1],
      ['Sale', 1],
      ['S', 1],
      ['Dywidenda', 1],
      ['Odsetki', 1],
      ['Kupon', 1],
      ['Opłata za prowadzenie', -1],
      ['Fee', -1],
      ['Wpłata', 1],
      ['Przelew', -1],
      ['Split', 0],
    ].map(([t, a]) => classify(t as string, a as number));
    expect(kinds).toEqual([
      'buy',
      'buy',
      'sell',
      'sell',
      'dividend',
      'interest',
      'interest',
      'fee',
      'fee',
      'deposit',
      'withdrawal',
      'other',
    ]);
  });

  it('takes taxes and commissions on a trade for what they are, not for the trade', () => {
    expect(classify('Prowizja od transakcji kupna', -4.88)).toBe('fee');
    expect(classify('Commission on sale', -1)).toBe('fee');
    expect(classify('Podatek od sprzedaży', -19)).toBe('tax');
    expect(classify('Withholding tax on dividend', -1.9)).toBe('tax');
  });
});

describe('rowIds', () => {
  it('numbers the same row again, so a repeated row keeps its own id', () => {
    const id = rowIds();
    expect([id('a', null, 1), id('a', null, 1), id('a', '', 1)]).toEqual([
      'row:a||1|0',
      'row:a||1|1',
      'row:a||1|2',
    ]);
    expect(rowIds()('a', null, 1)).toBe('row:a||1|0');
  });
});

describe('symbolOf', () => {
  it('takes the market from the ISIN, then the currency, then Warsaw', () => {
    expect(symbolOf(' cd projekt ', 'PLOPTTC00011')).toBe('CDPROJEKT.PL');
    expect(symbolOf('VOD', 'GB00BH4HKS39', 'USD')).toBe('VOD.UK');
    expect(symbolOf('AAPL', 'us0378331005')).toBe('AAPL.US');
    expect(symbolOf('BOND', 'XS1234567890', 'EUR')).toBe('BOND.DE');
    expect(symbolOf('AAPL', null, ' usd ')).toBe('AAPL.US');
    expect(symbolOf('ABC', 'not an isin', 'GBP')).toBe('ABC.UK');
    expect(symbolOf('ABC', null, 'JPY')).toBe('ABC.PL');
    expect(symbolOf('ABC')).toBe('ABC.PL');
  });

  it('keeps a market the label has and refuses an empty label', () => {
    expect(symbolOf('cdr.pl', 'US0378331005', 'USD')).toBe('CDR.PL');
    expect(symbolOf('BRK.B', null, 'USD')).toBe('BRK.B.US');
    expect(symbolOf('  ')).toBeNull();
  });
});

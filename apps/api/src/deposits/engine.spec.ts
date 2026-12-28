import { describe, expect, it } from 'vitest';
import {
  brokenOffer,
  CAPITALIZATIONS,
  type DepositTerms,
  lastDay,
  outlook,
  periods,
  valueOn,
  waiting,
  worthIn,
} from './engine.js';
import { DEPOSIT_TAX } from './rules.js';

const deposit = (more: Partial<DepositTerms> = {}): DepositTerms => ({
  amount: 10_000,
  rate: 6,
  startOn: '2026-01-01',
  endOn: '2026-03-31',
  capitalization: 'end',
  closedOn: null,
  ...more,
});

describe('the last day', () => {
  it('is the day before the same date months later', () => {
    expect(lastDay('2026-01-01', 3)).toBe('2026-03-31');
    expect(lastDay('2026-01-10', 1)).toBe('2026-02-09');
    expect(lastDay('2026-01-31', 1)).toBe('2026-02-27');
    expect(lastDay('2028-02-29', 12)).toBe('2029-02-27');
  });
});

describe('interest and tax', () => {
  it('takes 19% by art. 30a ust. 1 pkt 3 of the act on personal income tax, with its source', () => {
    expect(DEPOSIT_TAX.rate).toBe(0.19);
    expect(DEPOSIT_TAX.rateSource).toMatch(/^https:\/\/api\.sejm\.gov\.pl\//);
    expect(DEPOSIT_TAX.roundingSource).toMatch(/^https:\/\/api\.sejm\.gov\.pl\//);
  });

  it('pays everything at the end: days kept of a year of 365', () => {
    // 10 000 × 6% × 90 / 365 = 147.945… up to 147.95; tax 28.1105 up to 28.12.
    expect(outlook(deposit())).toEqual({
      endOn: '2026-03-31',
      days: 90,
      interest: 147.95,
      tax: 28.12,
      atEnd: 10_119.83,
    });
  });

  it('adds the interest after tax to the base every month', () => {
    const d = deposit({ capitalization: 'monthly' });
    expect(periods(d)).toEqual([
      { from: '2026-01-01', to: '2026-01-31', base: 10_000, interest: 50.96, tax: 9.69 },
      { from: '2026-02-01', to: '2026-02-28', base: 10_041.27, interest: 46.22, tax: 8.79 },
      { from: '2026-03-01', to: '2026-03-31', base: 10_078.7, interest: 51.36, tax: 9.76 },
    ]);
    expect(outlook(d)).toMatchObject({ interest: 148.54, tax: 28.24, atEnd: 10_120.3 });
  });

  it('capitalizes every quarter and every year, the last stretch shorter', () => {
    const q = deposit({ capitalization: 'quarterly', endOn: '2026-08-15' });
    expect(periods(q).map((p) => [p.from, p.to])).toEqual([
      ['2026-01-01', '2026-03-31'],
      ['2026-04-01', '2026-06-30'],
      ['2026-07-01', '2026-08-15'],
    ]);
    const y = deposit({ capitalization: 'yearly', endOn: '2027-12-31' });
    expect(periods(y).map((p) => [p.from, p.to])).toEqual([
      ['2026-01-01', '2026-12-31'],
      ['2027-01-01', '2027-12-31'],
    ]);
    // 600 the first year, tax 114; the second year on 10 486.
    expect(outlook(y)).toMatchObject({ interest: 1_229.16, tax: 233.55, atEnd: 10_995.61 });
  });

  it('counts the 29th of February as one more day of a year of 365', () => {
    const leap = deposit({ rate: 5, startOn: '2028-01-01', endOn: '2028-12-31' });
    const plain = deposit({ rate: 5, startOn: '2027-01-01', endOn: '2027-12-31' });
    // 10 000 × 5% × 366 / 365 = 501.369… up to 501.37; tax 95.2603 up to 95.27.
    expect(outlook(leap)).toMatchObject({ days: 366, interest: 501.37, tax: 95.27, atEnd: 10_406.1 });
    expect(outlook(plain)).toMatchObject({ days: 365, interest: 500, tax: 95, atEnd: 10_405 });
  });

  it('rounds the interest and the tax up to full grosze, by art. 63 § 1a of the Tax Ordinance', () => {
    // 1 000 × 1% × 1 / 365 = 0.0274: 3 grosze; tax 0.0057: 1 grosz.
    const d = deposit({ amount: 1_000, rate: 1, startOn: '2026-05-05', endOn: '2026-05-05' });
    expect(outlook(d)).toMatchObject({ interest: 0.03, tax: 0.01, atEnd: 1_000.02 });
    // 10 000 × 3.65% × 1 / 365 = exactly 1 zł: not raised by a grosz; tax exactly 0.19.
    const whole = deposit({ rate: 3.65, startOn: '2026-05-05', endOn: '2026-05-05' });
    expect(outlook(whole)).toMatchObject({ interest: 1, tax: 0.19 });
  });

  it('gives no interest at 0%', () => {
    expect(outlook(deposit({ rate: 0 }))).toMatchObject({ interest: 0, tax: 0, atEnd: 10_000 });
  });
});

describe('the value on a day', () => {
  it('is nothing before the first day and the amount with one day of interest on it', () => {
    expect(valueOn(deposit(), '2025-12-31')).toBeNull();
    // 10 000 × 6% / 365 = 1.6438 up to 1.65; tax 0.3135 up to 0.32.
    expect(valueOn(deposit(), '2026-01-01')).toBe(10_001.33);
  });

  it('grows day by day after tax', () => {
    const d = deposit();
    const days = ['2026-01-15', '2026-02-01', '2026-03-01', '2026-03-30'];
    const values = days.map((day) => valueOn(d, day)!);
    expect(values).toEqual(values.toSorted((a, b) => a - b));
    expect(new Set(values).size).toBe(days.length);
  });

  for (const capitalization of CAPITALIZATIONS)
    it(`on the last day equals the amount at the end to a grosz (${capitalization})`, () => {
      for (const d of [
        deposit({ capitalization }),
        deposit({
          capitalization,
          amount: 123_456.78,
          rate: 7.35,
          startOn: '2027-11-30',
          endOn: '2030-02-27',
        }),
        deposit({ capitalization, amount: 0.01, rate: 99, startOn: '2028-02-29', endOn: '2028-03-01' }),
      ]) {
        expect(valueOn(d, d.endOn)).toBe(outlook(d).atEnd);
      }
    });

  it('stays at the amount at the end after the last day until the person says what happened', () => {
    const d = deposit({ capitalization: 'monthly' });
    expect(valueOn(d, '2026-06-30')).toBe(10_120.3);
    expect(waiting(d, '2026-03-31')).toBe(false);
    expect(waiting(d, '2026-04-01')).toBe(true);
    expect(waiting({ ...d, closedOn: '2026-04-01' }, '2026-04-02')).toBe(false);
  });

  it('a monthly stretch going on counts its own days on the base of the last one', () => {
    const d = deposit({ capitalization: 'monthly' });
    // January paid out: 10 041.27; then one day of February on it.
    expect(valueOn(d, '2026-01-31')).toBe(10_041.27);
    expect(valueOn(d, '2026-02-01')).toBe(10_042.61);
  });

  it('counts up to the day before the money came back', () => {
    const d = deposit({ closedOn: '2026-04-01' });
    expect(valueOn(d, '2026-03-31')).toBe(10_119.83);
    expect(valueOn(d, '2026-04-01')).toBeNull();
  });
});

describe('a deposit broken early', () => {
  it('gives back the amount when all interest is paid at the end', () => {
    const d = deposit();
    expect(brokenOffer(d, '2026-02-15')).toBe(10_000);
    // Until the day of breaking it counts what it would have earned; from that day it is gone.
    const broken = { ...d, closedOn: '2026-02-15' };
    expect(valueOn(broken, '2026-02-14')).toBeGreaterThan(10_000);
    expect(valueOn(broken, '2026-02-15')).toBeNull();
  });

  it('keeps the interest of stretches already paid out', () => {
    const d = deposit({ capitalization: 'monthly' });
    expect(brokenOffer(d, '2026-02-15')).toBe(10_041.27);
    expect(brokenOffer(d, '2026-02-01')).toBe(10_041.27);
    expect(brokenOffer(d, '2026-01-31')).toBe(10_000);
  });
});

describe('the worth of many deposits in zloty', () => {
  const pln = { ...deposit(), id: 1, currency: 'PLN' };
  const eur = { ...deposit({ amount: 1_000, rate: 0 }), id: 2, currency: 'EUR' };
  it('adds each at the rate of its currency that day', () => {
    const rates = new Map([['EUR', { '2026-03-31': 4.25 }]]);
    expect(worthIn([pln, eur], rates, '2026-03-31')).toEqual({ value: 10_119.83 + 4_250, unrated: [] });
  });

  it('leaves out one without a rate and one not counted that day', () => {
    expect(worthIn([pln, eur], new Map(), '2026-03-31')).toEqual({ value: 10_119.83, unrated: [2] });
    expect(worthIn([pln, eur], new Map(), '2025-01-01')).toEqual({ value: 0, unrated: [] });
  });
});

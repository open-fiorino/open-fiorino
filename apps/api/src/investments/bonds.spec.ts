import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addDays, addMonths } from '../common/dates.js';
import {
  bondInfo,
  bondOps,
  bondPayments,
  bondPrices,
  bondSeries,
  bondValue,
  earlyRedemption,
  learnRates,
  missingRates,
  parseBondSymbol,
  type BondSeries,
} from './bonds.js';
import type { EngineOp } from './engine.js';

/** Interest of one bond day by day, copied from the MF tables. */
interface Table {
  series: string;
  period: number;
  rate: number;
  from: string;
  /** Tables of monthly periods are for one day of purchase; the others for the first day of sale. */
  purchase?: string;
  interest: number[];
}
const TABLES: Table[] = JSON.parse(
  readFileSync(join(import.meta.dirname, 'fixtures/bond-tables.json'), 'utf8'),
);

describe('bondValue matches the Ministry of Finance interest tables', () => {
  for (const t of TABLES) {
    it(`${t.series}, period ${t.period} (${t.rate}%)`, () => {
      const s = bondSeries(t.series)!;
      expect(s.rates[t.period - 1]).toBe(t.rate);
      const end = addDays(t.from, t.interest.length - 1);
      const bought = t.purchase ?? s.firstDay;
      const paid = bondPayments(s, bought, end).find((p) => p.date === end && p.kind === 'interest');
      const wrong = t.interest.flatMap((interest, i) => {
        const day = addDays(t.from, i);
        // Interest paid out leaves on the last day of its period, so the bond is worth 100 zł again.
        const v = paid && day === end ? paid.amount : bondValue(s, bought, day)!.value - 100;
        return Math.abs(v - interest) < 0.001 ? [] : [`${day}: ${v} ≠ ${interest}`];
      });
      expect(wrong).toEqual([]);
    });
  }

  it('moves the table by the days a later purchase came after the first day of sale', () => {
    const s = bondSeries('EDO0534')!;
    expect(bondValue(s, '2024-05-15', '2024-05-15')!.value).toBe(100);
    // Table: 2024-06-01 is 0.58, so the bond bought 14 days later has that on 2024-06-15.
    expect(bondValue(s, '2024-05-15', '2024-06-15')!.value).toBe(100.58);
    expect(bondValue(s, '2024-05-15', '2025-05-15')!.value).toBe(106.8);
    expect(bondValue(s, '2024-05-15', '2024-05-14')).toBeNull();
  });
});

const made = (over: Partial<BondSeries>): BondSeries => ({ ...bondSeries('COI0528')!, ...over });

describe('bondValue past the known tables', () => {
  it('adds no interest in a period whose rate is not published', () => {
    const s = made({ series: 'EDO0534', type: 'EDO', rates: [6.8] });
    const v = bondValue(s, s.firstDay, '2025-11-01')!;
    expect(v).toEqual({ value: 106.8, period: 2, rate: null, matured: false });
  });

  it('pays COI interest every year and 100 zł at the end', () => {
    const s = made({ rates: [6.55, 6.15, 5, 4] });
    expect(bondPayments(s, '2024-05-10', '2030-01-01')).toEqual([
      { date: '2025-05-10', kind: 'interest', amount: 6.55 },
      { date: '2026-05-10', kind: 'interest', amount: 6.15 },
      { date: '2027-05-10', kind: 'interest', amount: 5 },
      { date: '2028-05-10', kind: 'interest', amount: 4 },
      { date: '2028-05-10', kind: 'redemption', amount: 100 },
    ]);
    expect(bondPayments(s, '2024-05-10', '2026-05-09')).toHaveLength(1);
    expect(bondValue(s, '2024-05-10', '2028-05-10')!.value).toBe(100);
  });

  it('redeems EDO with every year of interest compounded', () => {
    const s = made({ series: 'EDO0534', type: 'EDO', rates: [5, 5, 5, 5, 5, 5, 5, 5, 5, 5] });
    expect(bondPayments(s, '2024-05-01', '2035-01-01')).toEqual([
      { date: '2034-05-01', kind: 'redemption', amount: 162.89 },
    ]);
  });

  it('never redeems without the rate of the last year', () => {
    const s = made({ rates: [6.55, 6.15, 5] });
    expect(bondPayments(s, '2024-05-01', '2030-01-01').map((p) => p.kind)).toEqual([
      'interest',
      'interest',
      'interest',
    ]);
  });
});

describe('bond series and symbols', () => {
  it('reads the month of sale from the series', () => {
    expect(bondSeries('edo0534')).toMatchObject({
      type: 'EDO',
      firstDay: '2024-05-01',
      lastDay: '2024-05-31',
    });
    expect(bondSeries('COI0228')).toMatchObject({ firstDay: '2024-02-01', lastDay: '2024-02-29' });
    expect(bondSeries('COI1328')).toBeNull();
    expect(bondSeries('ROR1227')).toMatchObject({
      type: 'ROR',
      firstDay: '2026-12-01',
      lastDay: '2026-12-31',
    });
    expect(bondSeries('OTS0227')).toMatchObject({ firstDay: '2026-11-01', lastDay: '2026-11-30' });
    expect(bondSeries('ROD0139')).toMatchObject({ firstDay: '2027-01-01' });
    expect(bondSeries('POS0427')).toBeNull();
  });

  it('accepts a purchase day only inside the month of sale', () => {
    expect(parseBondSymbol('EDO0534@2024-05-31')?.purchase).toBe('2024-05-31');
    expect(parseBondSymbol('EDO0534@2024-06-01')).toBeNull();
    expect(parseBondSymbol('EDO0534.PL')).toBeNull();
  });

  it('describes a holding for the table', () => {
    expect(bondInfo('COI0528@2024-05-20', '2025-06-01')).toMatchObject({
      series: 'COI0528',
      maturity: '2028-05-20',
      period: 2,
      periods: 4,
      rate: 6.15,
    });
    expect(bondInfo('CDR.PL', '2025-06-01')).toBeNull();
  });

  it('prices every day from the purchase up to the redemption', () => {
    const s = made({ rates: [6.55, 6.15, 5, 4] });
    const p = bondPrices(s, '2024-05-10', '2030-01-01');
    expect(p[0]).toEqual({ date: '2024-05-10', close: 100 });
    expect(p.at(-1)!.date).toBe('2028-05-10');
    expect(p).toHaveLength(1462);
  });
});

describe('bondOps', () => {
  const op = (over: Partial<EngineOp>): EngineOp => ({
    id: 1,
    accountId: 1,
    instrumentId: 7,
    type: 'buy',
    date: '2024-05-10',
    time: '2024-05-10T12:00:00',
    quantity: 10,
    price: 100,
    amount: -1000,
    currency: 'PLN',
    ...over,
  });

  it('pays interest on what each account still holds and redeems the rest', () => {
    const series = made({ rates: [6.55, 6.15, 5, 4] });
    const ops = [
      op({}),
      op({ id: 2, accountId: 2, quantity: 5, amount: -500 }),
      op({ id: 3, type: 'sell', date: '2025-08-01', quantity: 4, price: 101, amount: 404 }),
    ];
    const out = bondOps(ops, 7, { series, purchase: '2024-05-10' }, '2027-01-01', -1);
    expect(out.map((o) => [o.accountId, o.type, o.date, o.amount])).toEqual([
      [1, 'interest', '2025-05-10', 65.5],
      [2, 'interest', '2025-05-10', 32.75],
      [1, 'interest', '2026-05-10', 36.9],
      [2, 'interest', '2026-05-10', 30.75],
    ]);
    expect(out.map((o) => o.id)).toEqual([-1, -2, -3, -4]);
    const end = bondOps(ops, 7, { series, purchase: '2024-05-10' }, '2029-01-01', -1).at(-1)!;
    expect(end).toMatchObject({ type: 'sell', date: '2028-05-10', quantity: 5, price: 100, amount: 500 });
  });
});

describe('bonds: edge cases', () => {
  it('knows a series without published rates', () => {
    expect(bondSeries(' coi0199 ')).toMatchObject({
      series: 'COI0199',
      firstDay: '2095-01-01',
      rates: [null, null, null, null],
    });
    expect(bondValue(bondSeries('COI0199')!, '2095-01-01', '2096-06-01')).toEqual({
      value: 100,
      period: 2,
      rate: null,
      matured: false,
    });
  });

  it('adds no COI interest in a period whose rate is not published', () => {
    const s = made({ rates: [6.55, null, 5] });
    expect(bondValue(s, s.firstDay, '2025-11-01')).toEqual({
      value: 100,
      period: 2,
      rate: null,
      matured: false,
    });
    expect(bondValue(s, s.firstDay, '2026-11-01')).toMatchObject({ period: 3, rate: 5 });
    expect(bondValue(s, s.firstDay, '2024-04-30')).toBeNull();
  });

  it('keeps EDO interest of the known years after a gap in the tables', () => {
    const s = made({ series: 'EDO0534', type: 'EDO', rates: [5, null, 5] });
    expect(bondValue(s, s.firstDay, '2027-06-01')).toEqual({
      value: 105,
      period: 4,
      rate: null,
      matured: false,
    });
    expect(bondValue(s, s.firstDay, '2034-05-01')).toEqual({
      value: 105,
      period: 11,
      rate: null,
      matured: false,
    });
  });

  it('matures a bond bought on a leap day on the day its interest periods end', () => {
    const s = made({
      series: 'EDO0234',
      type: 'EDO',
      firstDay: '2024-02-01',
      lastDay: '2024-02-29',
      rates: Array(10).fill(5),
    });
    const redemption = bondPayments(s, '2024-02-29', '2035-01-01').at(-1)!;
    expect(redemption).toEqual({ date: '2034-03-01', kind: 'redemption', amount: 162.89 });
    const prices = bondPrices(s, '2024-02-29', '2035-01-01');
    expect(prices.at(-1)).toEqual({ date: '2034-03-01', close: 162.89 });
    expect(bondInfo('EDO0234@2024-02-29', '2026-01-01')?.maturity).toBe('2034-03-01');
    expect(bondInfo('COI0228@2024-02-29', '2026-01-01')?.maturity).toBe('2028-02-29');
  });

  it('prices only up to the given day before the redemption', () => {
    const s = made({ rates: [6.55, 6.15, 5, 4] });
    const p = bondPrices(s, '2024-05-10', '2024-05-12');
    expect(p.map((x) => x.date)).toEqual(['2024-05-10', '2024-05-11', '2024-05-12']);
    expect(p[2].close).toBe(100.04);
  });

  it('describes a holding before its purchase day as bought today', () => {
    expect(bondInfo('COI0528@2024-05-20', '2024-01-01')).toMatchObject({
      period: 1,
      matured: false,
      rate: 6.55,
    });
  });

  it('pays nothing to an account that sold everything or holds an unknown quantity', () => {
    const op = (over: Partial<EngineOp>): EngineOp => ({
      id: 1,
      accountId: 1,
      instrumentId: 7,
      type: 'buy',
      date: '2024-05-10',
      time: '2024-05-10T12:00:00',
      quantity: 10,
      price: 100,
      amount: -1000,
      currency: 'PLN',
      ...over,
    });
    const series = made({ rates: [6.55, 6.15, 5, 4] });
    const ops = [
      op({}),
      op({ id: 2, type: 'sell', date: '2025-01-02', amount: 1000 }),
      op({ id: 3, accountId: 2, quantity: null }),
      op({ id: 4, accountId: 3, quantity: 3 }),
      op({ id: 5, accountId: 3, instrumentId: 8, quantity: 50 }),
    ];
    const out = bondOps(ops, 7, { series, purchase: '2024-05-10' }, '2025-12-31', -10);
    expect(out.map((o) => [o.id, o.accountId, o.amount])).toEqual([[-10, 3, 19.65]]);
  });
});

describe('bonds with periods other than a year', () => {
  it('ROR pays every month on the day of the purchase, or the last day of a shorter month', () => {
    const s = made({ ...bondSeries('ROR1227')!, rates: Array(12).fill(4) });
    const paid = bondPayments(s, '2026-12-31', '2028-01-01');
    expect(paid.slice(0, 4).map((p) => p.date)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
    expect(paid.filter((p) => p.kind === 'interest').every((p) => p.amount === 0.33)).toBe(true);
    expect(paid.at(-1)).toEqual({ date: '2027-12-31', kind: 'redemption', amount: 100 });
    expect(bondInfo('ROR1227@2026-12-31', '2027-01-05')).toMatchObject({
      maturity: '2027-12-31',
      period: 1,
      periods: 12,
      every: 1,
    });
  });

  it('OTS owes interest on the day of redemption alone', () => {
    const s = bondSeries('OTS0327')!;
    expect(s.rates).toEqual([2]);
    expect(bondValue(s, '2026-12-10', '2027-03-09')!.value).toBe(100);
    expect(bondValue(s, '2026-12-10', '2027-03-10')).toMatchObject({ value: 100.49, matured: true });
    expect(bondPayments(s, '2026-12-10', '2027-04-01')).toEqual([
      { date: '2027-03-10', kind: 'redemption', amount: 100.49 },
    ]);
  });

  it('redeems on the very day, not before', () => {
    const s = bondSeries('OTS0327')!;
    expect(bondPayments(s, '2026-12-10', '2027-03-09')).toEqual([]);
    expect(bondPayments(s, '2026-12-10', '2027-03-10')).toHaveLength(1);
    expect(bondValue(s, '2026-12-10', '2027-03-10')!.period).toBe(2);
  });

  it('TOS gives at the end what its issue letter says', () => {
    const s = bondSeries('TOS1229')!;
    expect(bondValue(s, s.firstDay, '2029-12-01')!.value).toBe(113.79);
  });
});

describe('earlyRedemption', () => {
  const early = (name: string, purchase: string, day: string) =>
    earlyRedemption(bondSeries(name)!, purchase, day);

  it('takes the fee of the series, but never more than the interest', () => {
    // 6.8% for 100 of 365 days is 1.86 zł, less than the fee of 2 zł.
    expect(early('EDO0534', '2024-05-01', '2024-08-09')).toEqual({ price: 100, fee: 1.86 });
    expect(early('EDO0534', '2024-05-01', '2025-05-01')).toEqual({ price: 104.8, fee: 2 });
    expect(early('EDO0934', '2024-09-01', '2025-09-01')!.fee).toBe(3);
    expect(early('EDO0834', '2024-08-01', '2025-08-01')!.fee).toBe(2);
  });

  it('may go below 100 zł once the interest of a period was paid out', () => {
    expect(early('ROR1227', '2026-12-01', '2026-12-20')).toEqual({ price: 100, fee: 0.2 });
    expect(early('ROR1227', '2026-12-01', '2027-01-01')).toEqual({ price: 99.5, fee: 0.5 });
  });

  it('gives OTS back without interest and without a fee', () => {
    expect(early('OTS0327', '2026-12-01', '2027-01-10')).toEqual({ price: 100, fee: 0 });
  });

  it('takes what the issue letters of each kind say, before and from September 2024', () => {
    const paid = (kind: string, sold: string, months: number) => {
      const s = made({ ...bondSeries(`${kind}0199`)!, firstDay: sold, rates: Array(24).fill(12) });
      return earlyRedemption(s, sold, addMonths(sold, months))?.fee;
    };
    expect(['TOS', 'COI', 'EDO', 'ROS', 'ROD'].map((k) => paid(k, '2024-08-01', 14))).toEqual([
      0.7, 0.7, 2, 0.7, 2,
    ]);
    expect(['TOS', 'COI', 'EDO', 'ROS', 'ROD'].map((k) => paid(k, '2024-09-01', 14))).toEqual([
      1, 2, 3, 2, 3,
    ]);
    expect([paid('ROR', '2026-01-01', 3), paid('DOR', '2026-01-01', 3)]).toEqual([0.5, 0.7]);
    expect([paid('EDO', '2016-10-01', 14), paid('ROD', '2016-10-01', 14)]).toEqual([undefined, 2]);
  });

  it('is there from the 7th day to the 20th before the redemption, for a known fee and rate', () => {
    expect(early('OTS0327', '2026-12-01', '2026-12-07')).toBeNull();
    expect(early('OTS0327', '2026-12-01', '2026-12-08')).not.toBeNull();
    expect(early('OTS0327', '2026-12-01', '2027-02-09')).not.toBeNull();
    expect(early('OTS0327', '2026-12-01', '2027-02-10')).toBeNull();
    expect(early('COI0124', '2020-01-01', '2021-02-01')).toBeNull();
    expect(early('EDO0534', '2024-05-01', '2030-02-01')).toBeNull();
  });
});

describe('rates newer than the ones in the code', () => {
  it('asks for periods that have started without a rate, each once, and takes what is read', () => {
    const [edo, ror] = [bondSeries('EDO0927')!, bondSeries('ROR0199')!];
    // Its table for year 4 is missing from the Ministry's list.
    expect(missingRates([edo, edo], '2026-12-24')).toEqual([
      { series: 'EDO0927', period: 4, from: '2020-09-01' },
    ]);
    expect(missingRates([ror], '2098-03-01').map((w) => w.from)).toEqual([
      '2098-01-01',
      '2098-02-01',
      '2098-03-01',
    ]);
    expect(missingRates([ror], '2097-12-31')).toEqual([]);

    learnRates([
      { series: 'ROR0199', period: 1, rate: 3.75 },
      { series: 'EDO0534', period: 1, rate: 99 },
    ]);
    expect(bondSeries('ROR0199')!.rates.slice(0, 2)).toEqual([3.75, null]);
    // What is in the code stays.
    expect(bondSeries('EDO0534')!.rates[0]).toBe(6.8);
  });
});

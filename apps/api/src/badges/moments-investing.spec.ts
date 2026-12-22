import { describe, expect, it } from 'vitest';
import type { MomentId } from './catalogue.js';
import { isMetal } from './facts.service.js';
import { type Asset, drops, growth, investingMoments, type InvestingFacts } from './moments-investing.js';
import { addDays } from '../common/dates.js';

const NONE: InvestingFacts = {
  today: '2026-12-20',
  accounts: [],
  whole: true,
  waiting: false,
  gaps: false,
  days: [],
  trades: [],
  assets: [],
  dividend: null,
  deposits: [],
  limits: [],
  prices: {},
};
const got = (f: Partial<InvestingFacts>, badge: MomentId) =>
  investingMoments({ ...NONE, ...f })
    .filter((e) => e.badge === badge)
    .map((e) => e.on);

const buy = (date: string, more = {}) => ({
  date,
  type: 'buy' as const,
  assetClass: 'stock' as const,
  redemption: false,
  ...more,
});
const sell = (date: string, more = {}) => ({ ...buy(date, more), type: 'sell' as const });
const asset = (more: Partial<Asset> = {}): Asset => ({
  assetClass: 'stock',
  metal: false,
  months: [{ month: '2026-01', value: 100, cost: 100 }],
  lots: [],
  ...more,
});
/** Days from `from` with the result of each; money paid in stays 1000. */
const line = (from: string, results: number[], paid = 1000) =>
  results.map((pnl, i) => ({ date: addDays(from, i), value: paid + pnl, pnl, stated: 0 }));
const flat = (from: string, n: number, pnl = 0) =>
  line(
    from,
    Array.from({ length: n }, () => pnl),
  );

describe('moments of an investor', () => {
  it('gives nothing without data', () => {
    expect(investingMoments(NONE)).toEqual([]);
  });

  it('first ones: a purchase, a bond, a fund, a dividend', () => {
    const trades = [
      buy('2026-01-02'),
      buy('2026-01-03', { assetClass: 'bond' }),
      buy('2026-01-04', { assetClass: 'fund' }),
    ];
    expect(got({ trades }, 'firstPurchase')).toEqual(['2026-01-02']);
    expect(got({ trades }, 'firstBond')).toEqual(['2026-01-03']);
    expect(got({ trades }, 'firstEtf')).toEqual(['2026-01-04']);
    expect(got({ trades: [sell('2026-01-03', { assetClass: 'bond' })] }, 'firstBond')).toEqual([]);
    expect(got({ dividend: '2026-01-05' }, 'firstDividend')).toEqual(['2026-01-05']);
  });

  it('investingYears: 1, 5 and 10 years from the first purchase', () => {
    expect(got({ trades: [buy('2025-12-21')] }, 'investingYears')).toEqual([]);
    expect(got({ trades: [buy('2025-12-20')] }, 'investingYears')).toEqual(['2026-12-20']);
    expect(got({ trades: [buy('2016-12-20')] }, 'investingYears')).toHaveLength(3);
  });

  it('fullIke and fullIkze: payments within the limit of a year', () => {
    const d = (date: string, amount: number, wrapper = 'ike') => ({ date, amount, wrapper });
    const l = (paid: number, kind: 'ike' | 'ikze' = 'ike', year = 2025) => ({
      year,
      kind,
      paid,
      limit: 1000,
    });
    const half = { deposits: [d('2025-01-01', 499), d('2025-05-01', 1)], limits: [l(500)] };
    expect(got(half, 'fullIke')).toEqual([]);
    const full = { deposits: [d('2025-01-01', 999.99), d('2025-06-01', 0.01)], limits: [l(1000)] };
    expect(got(full, 'fullIke')).toEqual(['2025-06-01']);
    expect(got(full, 'fullIkze')).toEqual([]);
    expect(got({ limits: [l(1000, 'ikze')] }, 'fullIkze')).toEqual(['2025-12-31']);
  });
});

describe('results of an investor', () => {
  it('does not take a deposit for a gain', () => {
    const days = [
      { date: '2026-01-01', value: 1000, pnl: 0, stated: 0 },
      { date: '2026-01-02', value: 5000, pnl: 0, stated: 0 },
      { date: '2026-01-03', value: 5500, pnl: 500, stated: 0 },
    ];
    expect(growth(days).map((d) => d.index)).toEqual([1, 1, 1.1]);
    // Neither money taken out for a loss, nor a stated value for a result.
    expect(growth([days[1]!, { date: '2026-01-03', value: 100, pnl: 0, stated: 0 }]).at(-1)!.index).toBe(1);
    const stated = [0, 1000].map((s, i) => ({
      date: `2026-01-0${i + 1}`,
      value: 1000 + s,
      pnl: 0,
      stated: s,
    }));
    expect(growth(stated).at(-1)!.index).toBe(1);
  });

  it('finds falls of a fifth and the day they were made up for', () => {
    const p = (index: number, i: number) => ({ date: `2026-01-0${i + 1}`, index });
    expect(drops([1, 0.81, 1].map(p))).toEqual([]);
    expect(drops([1, 0.8, 0.7, 1].map(p))).toEqual([{ from: '2026-01-02', back: '2026-01-04' }]);
    expect(drops([1, 0.8, 0.9].map(p))).toEqual([{ from: '2026-01-02', back: null }]);
    expect(drops([1, 0.8, 1 - 1e-13].map(p))).toEqual([{ from: '2026-01-02', back: '2026-01-03' }]);
  });

  it('greenYear and beatInflation: a whole calendar year', () => {
    const days = (gain: number, from = '2024-12-31') => [
      ...flat(from, 1),
      ...flat(addDays(from, 1), 400, gain),
    ];
    expect(got({ days: days(50) }, 'greenYear')).toEqual(['2025-12-31']);
    expect(got({ days: days(-50) }, 'greenYear')).toEqual([]);
    expect(got({ days: days(50, '2025-01-05') }, 'greenYear')).toEqual([]);
    const prices = { 2024: 100, 2025: 104 };
    expect(got({ days: days(50), prices }, 'beatInflation')).toEqual(['2025-12-31']);
    expect(got({ days: days(39), prices }, 'beatInflation')).toEqual([]);
    expect(got({ days: days(50) }, 'beatInflation')).toEqual([]);
  });

  it('doubled and tenTimes: value against cost of one asset', () => {
    const worth = (value: number) => ({
      days: flat('2026-01-01', 2),
      assets: [asset({ months: [{ month: '2026-01', value, cost: 100 }] })],
    });
    expect(got(worth(199), 'doubled')).toEqual([]);
    expect(got(worth(200), 'doubled')).toEqual(['2026-01-31']);
    expect(got(worth(999), 'tenTimes')).toEqual([]);
    expect(got(worth(1000), 'tenTimes')).toHaveLength(1);
  });

  it('a fall: steelNerves, backFromBottom', () => {
    const fall = {
      days: [
        ...line('2026-01-01', [0, -200, -250]),
        ...flat('2026-01-04', 40, -250),
        ...line('2026-02-13', [10]),
      ],
    };
    expect(got(fall, 'backFromBottom')).toEqual(['2026-02-13']);
    expect(got(fall, 'steelNerves')).toEqual(['2026-02-01']);
    expect(got({ ...fall, trades: [sell('2026-01-20')] }, 'steelNerves')).toEqual([]);
    expect(got({ ...fall, today: '2026-01-31' }, 'steelNerves')).toEqual([]);
  });
});

describe('precious metals', () => {
  it('takes funds of metal, not mines and banks with gold in their name', () => {
    expect(isMetal('fund', 'iShares Physical Gold ETC')).toBe(true);
    expect(isMetal('fund', 'Beta ETF Złoto')).toBe(true);
    expect(isMetal('fund', 'VanEck Gold Miners UCITS ETF')).toBe(false);
    expect(isMetal('stock', 'Goldman Sachs')).toBe(false);
    expect(isMetal('stock', 'Barrick Gold')).toBe(false);
  });
});

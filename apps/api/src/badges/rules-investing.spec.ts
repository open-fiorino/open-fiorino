import { describe, expect, it } from 'vitest';
import type { BadgeId } from './catalogue.js';
import { isMetal } from './facts.service.js';
import { type Asset, drops, growth, investingBadges, type InvestingFacts } from './rules-investing.js';
import { addDays } from '../common/dates.js';

const NONE: InvestingFacts = {
  today: '2026-12-20',
  accounts: [],
  whole: true,
  days: [],
  trades: [],
  assets: [],
  cash: null,
  dividend: null,
  deposits: [],
  limits: [],
  spending: null,
  prices: {},
  backOnPlan: null,
};
const got = (f: Partial<InvestingFacts>, badge: BadgeId) =>
  investingBadges({ ...NONE, ...f })
    .filter((e) => e.badge === badge)
    .map((e) => e.on);

const buy = (date: string, more = {}) => ({
  date,
  type: 'buy' as const,
  amount: 100,
  assetClass: 'stock' as const,
  redemption: false,
  ...more,
});
const sell = (date: string, more = {}) => ({ ...buy(date, more), type: 'sell' as const });
const asset = (more: Partial<Asset> = {}): Asset => ({
  assetClass: 'stock',
  region: 'pl',
  currency: 'PLN',
  metal: false,
  months: [{ month: '2026-01', value: 100, cost: 100 }],
  lots: [],
  held: true,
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

describe('badges of an investor', () => {
  it('gives nothing without data', () => {
    expect(investingBadges(NONE)).toEqual([]);
  });

  it('accounts: a broker, IKE, IKZE, PPK, OKI, all three, two brokers', () => {
    const a = (wrapper: string, broker = 'xtb', since = '2026-02-01') => ({ wrapper, broker, since });
    expect(got({ accounts: [a('regular')] }, 'brokerAccount')).toEqual(['2026-02-01']);
    expect(got({ accounts: [a('regular')] }, 'ikeAccount')).toEqual([]);
    expect(got({ accounts: [a('ike')] }, 'ikeAccount')).toHaveLength(1);
    expect(got({ accounts: [a('ikze')] }, 'ikzeAccount')).toHaveLength(1);
    expect(got({ accounts: [a('ppk')] }, 'ppkAccount')).toHaveLength(1);
    expect(got({ accounts: [a('ike'), a('ikze')] }, 'futureSet')).toEqual([]);
    const oki = a('oki', 'xtb', '2026-03-01');
    expect(got({ accounts: [a('ike'), a('ikze'), oki] }, 'futureSet')).toEqual(['2026-03-01']);
    expect(got({ accounts: [oki] }, 'okiAccount')).toHaveLength(1);
    expect(got({ accounts: [a('ike'), a('ikze')] }, 'twoBrokers')).toEqual([]);
    expect(got({ accounts: [a('ike'), a('ikze', 'bossa', '2026-05-01')] }, 'twoBrokers')).toEqual([
      '2026-05-01',
    ]);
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

  it('paidIn: half a year, two and five years of spending', () => {
    const deposits = (amount: number) => [{ date: '2026-02-01', amount, wrapper: 'regular' }];
    expect(got({ deposits: deposits(29_999), spending: 5000 }, 'paidIn')).toEqual([]);
    expect(got({ deposits: deposits(30_000), spending: 5000 }, 'paidIn')).toHaveLength(1);
    expect(got({ deposits: deposits(300_000), spending: 5000 }, 'paidIn')).toHaveLength(3);
    expect(got({ deposits: deposits(300_000) }, 'paidIn')).toEqual([]);
  });

  it('retirement, fullIke, fullIkze and threeYears: payments within the limits of a year', () => {
    const d = (date: string, amount: number, wrapper = 'ike') => ({ date, amount, wrapper });
    const l = (paid: number, kind: 'ike' | 'ikze' = 'ike', year = 2025) => ({
      year,
      kind,
      paid,
      limit: 1000,
    });
    expect(got({ deposits: [d('2025-01-01', 499)], limits: [l(499)] }, 'retirement')).toEqual(['2025-01-01']);
    const half = { deposits: [d('2025-01-01', 499), d('2025-05-01', 1)], limits: [l(500)] };
    expect(got(half, 'retirement')).toEqual(['2025-01-01', '2025-05-01']);
    expect(got(half, 'fullIke')).toEqual([]);
    const full = { deposits: [d('2025-01-01', 999.99), d('2025-06-01', 0.01)], limits: [l(1000)] };
    expect(got(full, 'fullIke')).toEqual(['2025-06-01']);
    expect(got(full, 'fullIkze')).toEqual([]);
    expect(got({ limits: [l(1000, 'ikze')] }, 'fullIkze')).toEqual(['2025-12-31']);
    const years = (...ys: number[]) => ({ deposits: ys.map((y) => d(`${y}-04-01`, 1)) });
    expect(got(years(2022, 2023, 2025), 'threeYears')).toEqual([]);
    expect(got(years(2022, 2023, 2024), 'threeYears')).toEqual(['2024-04-01']);
    expect(
      got({ deposits: [2022, 2023, 2024].map((y) => d(`${y}-04-01`, 1, 'regular')) }, 'threeYears'),
    ).toEqual([]);
  });

  it('what is held at once: classes, regions, currencies, metal, number of assets', () => {
    const later = [{ month: '2026-03', value: 100, cost: 100 }];
    const apart = [asset(), asset({ assetClass: 'bond', months: later })];
    expect(got({ assets: apart }, 'severalBaskets')).toEqual(['2026-01-31']);
    expect(got({ assets: [asset(), asset({ assetClass: 'bond' })] }, 'severalBaskets')).toHaveLength(2);
    const regions = (...r: (Asset['region'] | null)[]) => ({ assets: r.map((region) => asset({ region })) });
    expect(got(regions('pl', 'us', null), 'threeRegions')).toEqual([]);
    expect(got(regions('pl', 'us', 'em'), 'threeRegions')).toHaveLength(1);
    const money = (...c: string[]) => ({ assets: c.map((currency) => asset({ currency })) });
    expect(got(money('PLN', 'USD', 'USD'), 'threeCurrencies')).toEqual([]);
    expect(got(money('PLN', 'USD', 'EUR'), 'threeCurrencies')).toHaveLength(1);
    expect(got({ assets: [asset({ assetClass: 'fund' })] }, 'preciousMetal')).toEqual([]);
    expect(got({ assets: [asset({ assetClass: 'fund', metal: true })] }, 'preciousMetal')).toHaveLength(1);
    expect(got({ assets: Array.from({ length: 19 }, () => asset()) }, 'collector')).toEqual([]);
    expect(got({ assets: Array.from({ length: 20 }, () => asset()) }, 'collector')).toHaveLength(1);
  });

  it('calmPart: a fifth in bonds; fourParts: shares, bonds, metal and cash', () => {
    const worth = (value: number, more: Partial<Asset>) =>
      asset({ ...more, months: [{ month: '2026-01', value, cost: value }] });
    const bond = (value: number) => ({ assets: [worth(80, {}), worth(value, { assetClass: 'bond' })] });
    expect(got(bond(19), 'calmPart')).toEqual([]);
    expect(got(bond(20), 'calmPart')).toHaveLength(1);
    const parts = [asset(), asset({ assetClass: 'bond' }), asset({ assetClass: 'fund', metal: true })];
    expect(got({ assets: parts, cash: 10 }, 'fourParts')).toHaveLength(1);
    expect(got({ assets: parts, cash: 0 }, 'fourParts')).toEqual([]);
    expect(got({ assets: parts, cash: null }, 'fourParts')).toEqual([]);
    expect(got({ assets: parts.slice(1), cash: 10 }, 'fourParts')).toEqual([]);
  });

  it('noDominance: three months without a company above a tenth', () => {
    const over = (n: number, value: number) => {
      const months = ['2026-01', '2026-02', '2026-03']
        .slice(0, n)
        .map((month) => ({ month, value, cost: 1 }));
      const rest = months.map((m) => ({ ...m, value: 100 - value }));
      return { assets: [asset({ months }), asset({ assetClass: 'fund', months: rest })] };
    };
    expect(got(over(3, 10), 'noDominance')).toEqual(['2026-03-31']);
    expect(got(over(3, 11), 'noDominance')).toEqual([]);
    expect(got(over(2, 10), 'noDominance')).toEqual([]);
  });

  it('balance: only after the portfolio left its plan and came back', () => {
    expect(got({}, 'balance')).toEqual([]);
    expect(got({ backOnPlan: '2026-05-05' }, 'balance')).toEqual(['2026-05-05']);
  });

  it('style: hotMonth, longDistance, yearWithoutSale, fridayThirteenth', () => {
    const trades = (n: number) => Array.from({ length: n }, () => buy('2026-05-05'));
    expect(got({ trades: trades(99) }, 'hotMonth')).toEqual([]);
    expect(got({ trades: trades(100) }, 'hotMonth')).toEqual(['2026-05-05']);
    expect(got({ assets: [asset({ lots: [{ date: '2021-12-21' }] })] }, 'longDistance')).toEqual([]);
    expect(got({ assets: [asset({ lots: [{ date: '2021-12-20' }] })] }, 'longDistance')).toEqual([
      '2026-12-20',
    ]);
    expect(got({ days: flat('2025-01-01', 365) }, 'yearWithoutSale')).toEqual([]);
    expect(got({ days: flat('2025-01-01', 366) }, 'yearWithoutSale')).toEqual(['2026-01-01']);
    expect(got({ days: flat('2025-01-01', 366), trades: [sell('2025-06-01')] }, 'yearWithoutSale')).toEqual(
      [],
    );
    const redeemed = [sell('2025-06-01', { redemption: true })];
    expect(got({ days: flat('2025-01-01', 366), trades: redeemed }, 'yearWithoutSale')).toHaveLength(1);
    expect(got({ trades: [buy('2026-02-13')] }, 'fridayThirteenth')).toEqual(['2026-02-13']);
    expect(got({ trades: [buy('2026-01-13'), buy('2026-02-12')] }, 'fridayThirteenth')).toEqual([]);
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

  it('rocketMonth: 30% in a month', () => {
    const days = (gain: number) => [...flat('2025-12-31', 1), ...flat('2026-01-01', 32, gain)];
    expect(got({ days: days(299) }, 'rocketMonth')).toEqual([]);
    expect(got({ days: days(300.01) }, 'rocketMonth')).toEqual(['2026-01-31']);
    expect(got({ days: days(400), whole: false }, 'rocketMonth')).toEqual([]);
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

  it('greenStreak: six months in a row with a gain', () => {
    const rising = (n: number) =>
      line(
        '2025-12-31',
        Array.from({ length: n }, (_, i) => i),
      );
    expect(got({ days: rising(150) }, 'greenStreak')).toEqual([]);
    expect(got({ days: rising(190) }, 'greenStreak')).toEqual(['2026-06-30']);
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

  it('a fall: boughtTheDip, steelNerves, backFromBottom', () => {
    const fall = {
      days: [
        ...line('2026-01-01', [0, -200, -250]),
        ...flat('2026-01-04', 40, -250),
        ...line('2026-02-13', [10]),
      ],
    };
    expect(got(fall, 'backFromBottom')).toEqual(['2026-02-13']);
    expect(got({ ...fall, trades: [buy('2026-01-01')] }, 'boughtTheDip')).toEqual([]);
    expect(got({ ...fall, trades: [buy('2026-01-02')] }, 'boughtTheDip')).toEqual(['2026-01-02']);
    expect(got({ ...fall, trades: [buy('2026-02-13')] }, 'boughtTheDip')).toEqual([]);
    expect(got(fall, 'steelNerves')).toEqual(['2026-02-01']);
    expect(got({ ...fall, trades: [sell('2026-01-20')] }, 'steelNerves')).toEqual([]);
    expect(got({ ...fall, today: '2026-01-31' }, 'steelNerves')).toEqual([]);
  });

  it('newPeak: a higher result than ever after at least a year', () => {
    const wait = (n: number) => ({
      days: [
        ...line('2025-01-01', [100]),
        ...flat('2025-01-02', n - 1, 50),
        ...line(addDays('2025-01-01', n), [101]),
      ],
    });
    expect(got(wait(364), 'newPeak')).toEqual([]);
    expect(got(wait(365), 'newPeak')).toEqual(['2026-01-01']);
  });

  it('sellOff: four fifths of the portfolio in a month', () => {
    const days = flat('2026-01-01', 70);
    expect(got({ days, trades: [sell('2026-02-10', { amount: 799 })] }, 'sellOff')).toEqual([]);
    expect(got({ days, trades: [sell('2026-02-10', { amount: 800 })] }, 'sellOff')).toEqual(['2026-02-28']);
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

import { describe, expect, it } from 'vitest';
import type { Asset, InvestingFacts } from './moments-investing.js';
import {
  closest,
  futureAccount,
  monthsFrom,
  patience,
  regularity,
  type RuleNow,
  safetyCushion,
  spreadRisk,
  usualSpending,
} from './rules.js';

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
const f = (more: Partial<InvestingFacts>): InvestingFacts => ({ ...NONE, ...more });
const buy = (date: string) => ({
  date,
  type: 'buy' as const,
  assetClass: 'stock' as const,
  redemption: false,
});
const asset = (more: Partial<Asset> = {}): Asset => ({
  assetClass: 'stock',
  metal: false,
  months: [],
  lots: [],
  ...more,
});
const UNKNOWN = { known: false };

describe('safety cushion: money in banks for three usual months of spending', () => {
  const months = ['2026-09', '2026-10', '2026-11'].map((month) => ({ month, income: 0, expenses: 5000 }));
  const at = (month: string, bank: number | null) => ({ month, day: `${month}-30`, bank });

  it('needs three full months to know usual spending', () => {
    expect(usualSpending(months, '2026-11')).toBe(5000);
    expect(usualSpending(months, '2026-10')).toBeNull();
  });

  it('is met with three months in the bank', () => {
    const r = safetyCushion({ months, wealth: [at('2026-11', 15_000)] });
    expect(r.first).toBe('2026-11-30');
    expect(r.now).toEqual({ known: true, met: true, share: 1, months: 3, missing: 0 });
  });

  it('just below says what is missing', () => {
    const r = safetyCushion({ months, wealth: [at('2026-11', 14_999)] });
    expect(r.first).toBeNull();
    expect(r.now).toMatchObject({ known: true, met: false, months: 3, missing: 1 });
  });

  it('is not known without a balance or three months of spending', () => {
    expect(safetyCushion({ months, wealth: [at('2026-11', null)] })).toEqual({ first: null, now: UNKNOWN });
    expect(safetyCushion({ months: months.slice(1), wealth: [at('2026-11', 99_000)] })).toEqual({
      first: null,
      now: UNKNOWN,
    });
    expect(safetyCushion({ months, wealth: [] }).now).toEqual(UNKNOWN);
  });

  it('met before but not now keeps its day and says how it stands', () => {
    const r = safetyCushion({ months, wealth: [at('2026-11', 20_000), at('2026-12', 5000)] });
    expect(r.first).toBe('2026-11-30');
    expect(r.now).toMatchObject({ known: true, met: false, months: 1, missing: 10_000 });
  });
});

describe('regularity: a purchase in each of four quarters in a row', () => {
  const year = ['2026-01-15', '2026-04-15', '2026-07-15', '2026-10-15'].map(buy);

  it('is met on the purchase of the fourth quarter', () => {
    const r = regularity(f({ trades: year }));
    expect(r.first).toBe('2026-10-15');
    expect(r.now).toMatchObject({ known: true, met: true, quarters: 4 });
  });

  it('just below: a quarter missing in between', () => {
    const r = regularity(f({ trades: [year[0]!, year[2]!, year[3]!, buy('2025-10-01')] }));
    expect(r.first).toBeNull();
    expect(r.now).toMatchObject({ known: true, met: false, quarters: 2, share: 0.5 });
  });

  it('does not count the present quarter as a gap before it ends', () => {
    const r = regularity(f({ trades: [buy('2026-03-01'), buy('2026-04-01'), buy('2026-07-01')] }));
    expect(r.now).toMatchObject({ quarters: 3 });
  });

  it('is not known when older purchases are not in the data', () => {
    expect(regularity(f({ trades: year.slice(2), gaps: true }))).toEqual({ first: null, now: UNKNOWN });
  });

  it('met before but not now', () => {
    const old = ['2024-01-15', '2024-04-15', '2024-07-15', '2024-10-15'].map(buy);
    const r = regularity(f({ trades: old }));
    expect(r.first).toBe('2024-10-15');
    expect(r.now).toMatchObject({ known: true, met: false, quarters: 0 });
  });
});

describe('account for the future: a payment to an IKE or an IKZE', () => {
  const paid = (date: string, wrapper = 'ike') => ({ date, amount: 100, wrapper });

  it('is met by a payment, which counts now for a year', () => {
    const r = futureAccount(f({ deposits: [paid('2026-03-01', 'ikze')] }));
    expect(r).toEqual({ first: '2026-03-01', now: { known: true, met: true, share: 0, last: '2026-03-01' } });
  });

  it('just below: money paid to an ordinary account', () => {
    const r = futureAccount(f({ deposits: [paid('2026-03-01', 'regular')] }));
    expect(r).toEqual({ first: null, now: { known: true, met: false, share: 0, last: null } });
  });

  it('is not known for an account whose payments are not in the data', () => {
    expect(futureAccount(f({ accounts: [{ wrapper: 'ike' }] }))).toEqual({ first: null, now: UNKNOWN });
  });

  it('met before but not now: the last payment is over a year old', () => {
    const r = futureAccount(f({ deposits: [paid('2024-05-01'), paid('2025-12-20')] }));
    expect(r.first).toBe('2024-05-01');
    expect(r.now).toMatchObject({ known: true, met: false, last: '2025-12-20' });
  });
});

describe('spread risk: two kinds of assets and no company above a tenth, at the end of a month', () => {
  const worth = (month: string, value: number) => [{ month, value, cost: value }];
  const mix = (month: string, company: number, more: Partial<Asset> = {}) => [
    asset({ months: worth(month, company) }),
    asset({ assetClass: 'fund', months: worth(month, 100 - company), ...more }),
  ];

  it('is met at the end of the month', () => {
    const r = spreadRisk(f({ assets: mix('2026-10', 10) }));
    expect(r.first).toBe('2026-10-31');
    expect(r.now).toEqual({ known: true, met: true, share: 1, kinds: 2, biggest: 0.1 });
  });

  it('just below: one company is above a tenth, or only one kind is held', () => {
    const r = spreadRisk(f({ assets: mix('2026-10', 11) }));
    expect(r.first).toBeNull();
    expect(r.now).toMatchObject({ known: true, met: false, kinds: 2, biggest: 0.11 });
    const one = spreadRisk(f({ assets: [asset({ assetClass: 'fund', months: worth('2026-10', 100) })] }));
    expect(one.now).toMatchObject({ known: true, met: false, kinds: 1, biggest: 0 });
  });

  it('counts metal as a kind of its own and waits for the month to end', () => {
    const gold = [
      asset({ assetClass: 'fund', months: worth('2026-12', 50) }),
      asset({ assetClass: 'fund', metal: true, months: worth('2026-12', 50) }),
    ];
    expect(spreadRisk(f({ assets: gold }))).toMatchObject({ first: null, now: { met: true, kinds: 2 } });
  });

  it('is not known while prices are on their way or nothing held has a value', () => {
    expect(spreadRisk(f({ assets: mix('2026-10', 10), waiting: true })).now).toEqual(UNKNOWN);
    expect(spreadRisk(f({ assets: [asset({ months: worth('2026-10', 0) })] })).now).toEqual(UNKNOWN);
  });

  it('met before but not now', () => {
    const assets = [
      asset({ months: [...worth('2026-10', 10), ...worth('2026-11', 50)] }),
      asset({ assetClass: 'fund', months: [...worth('2026-10', 90), ...worth('2026-11', 50)] }),
    ];
    const r = spreadRisk(f({ assets }));
    expect(r.first).toBe('2026-10-31');
    expect(r.now).toMatchObject({ known: true, met: false, biggest: 0.5 });
  });
});

describe('patience: a purchase still held after three years', () => {
  const held = (...dates: string[]) => [asset({ lots: dates.map((date) => ({ date })) })];

  it('is met three years after the purchase', () => {
    const r = patience(f({ assets: held('2023-12-20', '2026-01-01') }));
    expect(r).toEqual({ first: '2026-12-20', now: { known: true, met: true, share: 1, months: 36 } });
  });

  it('just below: a day short', () => {
    const r = patience(f({ assets: held('2023-12-21') }));
    expect(r.first).toBeNull();
    expect(r.now).toMatchObject({ known: true, met: false, months: 35 });
  });

  it('is not known when the data sold more than it bought', () => {
    expect(patience(f({ assets: held('2026-01-01'), gaps: true }))).toEqual({ first: null, now: UNKNOWN });
  });

  it('met before but not now: the old purchase was sold', () => {
    const before = patience(f({ assets: held('2020-01-01'), today: '2024-01-01' }));
    const after = patience(f({ assets: held('2026-06-01') }));
    expect(before.first).toBe('2023-01-01');
    expect(after).toMatchObject({ first: null, now: { known: true, met: false, months: 6 } });
  });

  it('says nothing of months without a purchase held', () => {
    expect(patience(NONE).now).toEqual({ known: true, met: false, share: 0 });
  });

  it('counts whole months', () => {
    expect(monthsFrom('2024-01-31', '2024-02-29')).toBe(0);
    expect(monthsFrom('2024-01-15', '2026-12-20')).toBe(35);
  });
});

describe('the rule closest to being met', () => {
  const now = (share: number, met = false): RuleNow => ({ known: true, met, share });

  it('is the one of those never met that is furthest on its way, and none when nothing is known', () => {
    expect(
      closest([
        { id: 'safetyCushion', met: '2026-01-01', now: now(0.2) },
        { id: 'regularity', met: null, now: now(0.5) },
        { id: 'patience', met: null, now: now(0.75) },
        { id: 'spreadRisk', met: null, now: UNKNOWN },
      ]),
    ).toBe('patience');
    expect(closest([{ id: 'patience', met: null, now: UNKNOWN }])).toBeNull();
    expect(closest([{ id: 'patience', met: '2026-01-01', now: now(1, true) }])).toBeNull();
    expect(
      closest([
        { id: 'regularity', met: null, now: now(0) },
        { id: 'futureAccount', met: null, now: now(0) },
      ]),
    ).toBeNull();
  });
});

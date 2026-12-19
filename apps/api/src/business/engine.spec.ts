import { describe, expect, it } from 'vitest';
import {
  coverage,
  healthOf,
  leaseStatus,
  monthFlows,
  payoutHistory,
  monthlyCosts,
  publicDue,
  safePayout,
  type Settings,
  settle,
  socialOf,
  yearTax,
} from './engine.js';
import { RULES } from './rules.js';

const R = RULES[2026];
const base: Settings = {
  tax: 'scale',
  lumpRate: null,
  zus: 'start',
  zusBase: null,
  sickness: true,
  vat: 'exempt',
};
const dueOf = (s: ReturnType<typeof settle>, kind: string) => s.dues.find((d) => d.kind === kind);

describe('rules', () => {
  it('names an official source for every year', () => {
    for (const r of Object.values(RULES)) {
      expect(r.sources.length).toBeGreaterThan(0);
      for (const s of r.sources)
        expect(s.url).toMatch(/^https:\/\/(www\.)?(zus|biznes\.gov|podatki\.gov)\.pl\//);
    }
  });
});

describe('socialOf', () => {
  it('matches the full contributions of 2026 published by ZUS', () => {
    expect(socialOf(R, { zus: 'full', zusBase: null, sickness: true }).total).toBe(1926.76);
    expect(socialOf(R, { zus: 'full', zusBase: null, sickness: false }).total).toBe(1788.29);
  });

  it('matches the preferential ones, without the Labour Fund', () => {
    const s = socialOf(R, { zus: 'preferential', zusBase: null, sickness: true });
    expect(s.total).toBe(456.18);
    expect(s.labourFund).toBe(0);
    expect(socialOf(R, { zus: 'preferential', zusBase: null, sickness: false }).total).toBe(420.86);
  });

  it('charges nothing social on the start relief', () => {
    expect(socialOf(R, { zus: 'start', zusBase: null, sickness: true }).total).toBe(0);
  });

  it('counts Mały ZUS Plus from the base, kept between the preferential and the full one', () => {
    const s = socialOf(R, { zus: 'small_plus', zusBase: 3000, sickness: true });
    expect(s).toMatchObject({
      pension: 585.6,
      disability: 240,
      sickness: 73.5,
      accident: 50.1,
      labourFund: 0,
    });
    expect(s.total).toBe(949.2);
    expect(socialOf(R, { zus: 'small_plus', zusBase: 5000, sickness: true }).labourFund).toBe(122.5);
    expect(socialOf(R, { zus: 'small_plus', zusBase: 100, sickness: true }).total).toBe(456.18);
    expect(socialOf(R, { zus: 'small_plus', zusBase: 99_999, sickness: true }).total).toBe(1926.76);
  });
});

describe('healthOf', () => {
  it('takes 9% of income on the scale and 4.9% on the flat tax, at least the minimum', () => {
    expect(healthOf(R, 'scale', '2026-03', 10_000, 0)).toBe(900);
    expect(healthOf(R, 'linear', '2026-03', 10_000, 0)).toBe(490);
    expect(healthOf(R, 'linear', '2026-03', 1000, 0)).toBe(432.54);
    expect(healthOf(R, 'scale', '2026-01', -500, 0)).toBe(314.96);
  });

  it('takes the lump sum tier by revenue from the start of the year', () => {
    expect(healthOf(R, 'lump', '2026-03', 0, 60_000)).toBe(498.35);
    expect(healthOf(R, 'lump', '2026-03', 0, 70_000)).toBe(830.58);
    expect(healthOf(R, 'lump', '2026-03', 0, 400_000)).toBe(1495.04);
  });
});

describe('yearTax', () => {
  const y = { revenue: 100_000, costs: 0, social: 0, labourFund: 0, health: 20_000 };

  it('deducts health on the flat tax only up to the yearly limit', () => {
    expect(yearTax(R, { tax: 'linear', lumpRate: null }, y)).toBe(Math.round(0.19 * (100_000 - 14_100)));
  });

  it('deducts social contributions without the Labour Fund and half of health on the lump sum', () => {
    const v = { revenue: 10_000, costs: 0, social: 1000, labourFund: 100, health: 400 };
    expect(yearTax(R, { tax: 'lump', lumpRate: 10 }, v)).toBe(Math.round(0.1 * (10_000 - 900 - 200)));
  });

  it('never goes below zero on the scale', () => {
    expect(yearTax(R, { tax: 'scale', lumpRate: null }, { ...y, revenue: 10_000 })).toBe(0);
  });
});

describe('settle', () => {
  it('charges the tax scale on income from the start of the year, 32% above the threshold', () => {
    const flows = ['01', '02', '03', '04'].map((m) => ({
      month: `2026-${m}`,
      revenue: 50_000,
      costs: 10_000,
    }));
    expect(settle(R, base, flows, '2026-01').pit).toBe(1200);
    expect(settle(R, base, flows, '2026-02').pit).toBe(4800);
    expect(settle(R, base, flows, '2026-03').pit).toBe(4800);
    expect(settle(R, base, flows, '2026-04').pit).toBe(12_800);
    expect(dueOf(settle(R, base, flows, '2026-02'), 'zus')).toEqual({
      kind: 'zus',
      date: '2026-03-20',
      amount: 3600,
      period: '2026-02',
    });
  });

  it('reserves the flat tax with full ZUS and health deducted', () => {
    const s = settle(
      R,
      { ...base, tax: 'linear', zus: 'full' },
      [{ month: '2026-01', revenue: 30_000, costs: 5000 }],
      '2026-01',
    );
    expect(s.health).toBe(1130.59);
    expect(s.pit).toBe(4169);
    expect(dueOf(s, 'zus')!.amount).toBe(3057.35);
  });

  it('reserves the lump sum with preferential ZUS and its health tier', () => {
    const s = settle(
      R,
      { ...base, tax: 'lump', lumpRate: 12, zus: 'preferential', sickness: false },
      [{ month: '2026-01', revenue: 10_000, costs: 9000 }],
      '2026-01',
    );
    expect(s.health).toBe(498.35);
    expect(s.pit).toBe(1120);
    expect(dueOf(s, 'zus')!.amount).toBe(919.21);
  });

  it('reserves Mały ZUS Plus from its base', () => {
    const s = settle(
      R,
      { ...base, zus: 'small_plus', zusBase: 3000 },
      [{ month: '2026-05', revenue: 0, costs: 0 }],
      '2026-05',
    );
    expect(dueOf(s, 'zus')!.amount).toBe(949.2 + 432.54);
    expect(s.pit).toBe(0);
  });

  it('takes VAT out of revenue and costs; monthly due on the 25th of the next month', () => {
    const s = settle(
      R,
      { ...base, tax: 'linear', vat: 'monthly' },
      [{ month: '2026-12', revenue: 12_300, costs: 2460 }],
      '2026-12',
    );
    expect(dueOf(s, 'vat')).toEqual({ kind: 'vat', date: '2027-01-25', amount: 1840, period: '2026-12' });
    expect(dueOf(s, 'pit')!.date).toBe('2027-01-20');
    expect(s.pit).toBe(Math.round(0.19 * (10_000 - 2000 - 432.54)));
  });

  it('collects quarterly VAT of the quarter so far, due after the quarter', () => {
    const flows = [
      { month: '2026-01', revenue: 1230, costs: 0 },
      { month: '2026-02', revenue: 1230, costs: 0 },
    ];
    expect(dueOf(settle(R, { ...base, vat: 'quarterly' }, flows, '2026-02'), 'vat')).toEqual({
      kind: 'vat',
      date: '2026-04-25',
      amount: 460,
      period: '2026-Q1',
    });
  });

  it('owes no VAT when exempt and leaves out payments of zero', () => {
    const s = settle(R, base, [{ month: '2026-06', revenue: 1000, costs: 0 }], '2026-06');
    expect(s.dues.map((d) => d.kind)).toEqual(['zus']);
  });
});

describe('monthFlows', () => {
  it('keeps payouts home and payments to ZUS and the tax office out of costs', () => {
    const f = monthFlows([
      { date: '2026-11-03', amount: 24_600, text: 'faktura 1', payout: false },
      { date: '2026-11-10', amount: -250, text: 'biuro rachunkowe', payout: false },
      { date: '2026-11-20', amount: -1926.76, text: 'zus skladki', payout: false },
      { date: '2026-11-20', amount: -3950, text: 'mikrorachunek podatkowy pit', payout: false },
      { date: '2026-11-28', amount: -12_900, text: 'wyplata', payout: true },
    ]).get('2026-11')!;
    expect(f).toMatchObject({ revenue: 24_600, costs: 250, payouts: 12_900 });
    expect([...f.paid]).toEqual(['zus', 'pit']);
  });

  it('recognises public payments by their words', () => {
    expect(publicDue('zaklad ubezpieczen spolecznych')).toBe('zus');
    expect(publicDue('jpk v7m vat 11 2026')).toBe('vat');
    expect(publicDue('urzad skarbowy ppe')).toBe('pit');
    expect(publicDue('stacja paliw')).toBeNull();
  });
});

describe('safe payout', () => {
  it('averages three full months of costs and adds ZUS', () => {
    const flows = new Map([
      ['2026-11', { month: '2026-11', revenue: 0, costs: 1800 }],
      ['2026-10', { month: '2026-10', revenue: 0, costs: 1700 }],
      ['2026-09', { month: '2026-09', revenue: 0, costs: 1870 }],
      ['2026-12', { month: '2026-12', revenue: 0, costs: 99_999 }],
    ]);
    expect(monthlyCosts(flows, '2026-12', 1926.76)).toBe(3716.76);
  });

  it('is the balance minus the reserve minus two months of costs', () => {
    expect(safePayout(41_300, 10_776.76, 3716.76)).toEqual({ buffer: 7433.52, safe: 23_089.72 });
  });

  it('marks payments set aside while the balance covers them in date order', () => {
    const c = coverage(
      [
        { date: '2027-01-25', amount: 500 },
        { date: '2027-01-20', amount: 800 },
      ],
      1000,
    );
    expect(c.map((x) => [x.date, x.covered, x.missing])).toEqual([
      ['2027-01-20', true, 0],
      ['2027-01-25', false, 300],
    ]);
  });
});

describe('payoutHistory', () => {
  const flow = (month: string, revenue: number, payouts: number) =>
    [month, { month, revenue, costs: 0, payouts }] as const;

  it('takes six months without VAT and the part of the revenue paid out to home', () => {
    const flows = new Map([
      flow('2026-09', 24_600, 12_900),
      flow('2026-11', 12_300, 6000),
      flow('2026-12', 0, 0),
    ]);
    const h = payoutHistory(flows, '2026-12', () => 0.23);
    expect(h.months.map((m) => [m.month, m.revenue, m.payouts])).toEqual([
      ['2026-07', null, null],
      ['2026-08', null, null],
      ['2026-09', 20_000, 12_900],
      ['2026-10', 0, 0],
      ['2026-11', 10_000, 6000],
      ['2026-12', 0, 0],
    ]);
    expect(h).toMatchObject({ revenue: 30_000, payouts: 18_900, share: 0.63 });
  });

  it('leaves out a year without a confirmed VAT rate and has no share without revenue', () => {
    const flows = new Map([flow('2026-12', 1230, 100), flow('2027-01', 2460, 500)]);
    const h = payoutHistory(flows, '2027-01', (y) => (y === 2026 ? 0.23 : null), 2);
    expect(h.months.map((m) => m.revenue)).toEqual([1000, null]);
    expect(h).toMatchObject({ revenue: 1000, payouts: 100, share: 0.1 });
    expect(payoutHistory(new Map(), '2027-01', () => 0).share).toBeNull();
  });
});

describe('leaseStatus', () => {
  it('counts installments paid and left, the rest without VAT and the end', () => {
    const s = leaseStatus(
      { firstDue: '2025-06-15', months: 36, installment: 1420, buyout: 1190 },
      '2026-12-22',
    );
    expect(s).toMatchObject({ paid: 19, left: 17, rest: 24_140, next: '2027-01-15', end: '2028-05-15' });
  });

  it('keeps the day of a month-end start in short months', () => {
    expect(
      leaseStatus({ firstDue: '2026-01-31', months: 2, installment: 1, buyout: 0 }, '2026-01-01').end,
    ).toBe('2026-02-28');
  });
});

describe('limits and edge cases', () => {
  const zero = { revenue: 0, costs: 0, social: 0, labourFund: 0, health: 0 };
  const scale = { tax: 'scale', lumpRate: null } as const;

  it('takes Mały ZUS Plus from the full base without a base of its own', () => {
    expect(socialOf(R, { zus: 'small_plus', zusBase: null, sickness: true }).total).toBe(1926.76);
  });

  it('adds the Labour Fund from a base exactly at the minimum wage', () => {
    expect(socialOf(R, { zus: 'small_plus', zusBase: 4806, sickness: false }).labourFund).toBe(117.75);
    expect(socialOf(R, { zus: 'small_plus', zusBase: 4805.99, sickness: false }).labourFund).toBe(0);
  });

  it('keeps 12% up to the threshold and 32% only above it', () => {
    expect(yearTax(R, scale, { ...zero, revenue: 120_000 })).toBe(10_800);
    expect(yearTax(R, scale, { ...zero, revenue: 120_000.01 })).toBe(10_800);
    expect(yearTax(R, scale, { ...zero, revenue: 120_100 })).toBe(10_832);
    expect(yearTax(R, scale, { ...zero, revenue: 30_000 })).toBe(0);
    expect(yearTax(R, scale, { ...zero, revenue: 30_100 })).toBe(12);
    expect(yearTax(R, scale, { ...zero, revenue: 1000, costs: 5000 })).toBe(0);
  });

  it('deducts health on the flat tax up to exactly the limit', () => {
    const linear = { tax: 'linear', lumpRate: null } as const;
    expect(yearTax(R, linear, { ...zero, revenue: 100_000, health: 14_100 })).toBe(16_321);
    expect(yearTax(R, linear, { ...zero, revenue: 100_000, health: 14_100.01 })).toBe(16_321);
    expect(yearTax(R, linear, { ...zero, revenue: 100_000, health: 14_000 })).toBe(16_340);
    expect(yearTax(R, linear, { ...zero, revenue: 1000, health: 5000 })).toBe(0);
  });

  it('owes no lump sum without a rate or a positive base', () => {
    expect(yearTax(R, { tax: 'lump', lumpRate: null }, { ...zero, revenue: 50_000 })).toBe(0);
    expect(yearTax(R, { tax: 'lump', lumpRate: 12 }, { ...zero, revenue: 100, social: 500 })).toBe(0);
  });

  it('moves to the next lump sum health tier one grosz above its limit', () => {
    expect(healthOf(R, 'lump', '2026-05', 0, 60_000)).toBe(498.35);
    expect(healthOf(R, 'lump', '2026-05', 0, 60_000.01)).toBe(830.58);
    expect(healthOf(R, 'lump', '2026-05', 0, 300_000)).toBe(830.58);
    expect(healthOf(R, 'lump', '2026-05', 0, 300_000.01)).toBe(1495.04);
    expect(healthOf(R, 'scale', '2026-02', 4806, 0)).toBe(432.54);
    expect(healthOf(R, 'scale', '2026-02', 4806.12, 0)).toBe(432.55);
  });

  it('counts a month without money between months with money', () => {
    const flows = [
      { month: '2026-01', revenue: 20_000, costs: 0 },
      { month: '2026-03', revenue: 20_000, costs: 0 },
    ];
    expect(settle(R, base, flows, '2026-02')).toMatchObject({ pit: 0, health: 432.54 });
    expect(settle(R, base, flows, '2026-03')).toMatchObject({ pit: 1200, health: 1800 });
  });

  it('settles quarterly VAT of the fourth quarter in January, empty months as zero', () => {
    const s = settle(
      R,
      { ...base, vat: 'quarterly' },
      [{ month: '2026-10', revenue: 1230, costs: 0 }],
      '2026-12',
    );
    expect(dueOf(s, 'vat')).toEqual({ kind: 'vat', date: '2027-01-25', amount: 230, period: '2026-Q4' });
    expect(dueOf(s, 'zus')!.date).toBe('2027-01-20');
  });

  it('owes no VAT when costs exceed revenue and adds small amounts in grosze', () => {
    const over = settle(
      R,
      { ...base, vat: 'monthly' },
      [{ month: '2026-06', revenue: 123, costs: 246 }],
      '2026-06',
    );
    expect(dueOf(over, 'vat')).toBeUndefined();
    const flows = monthFlows([
      { date: '2026-06-01', amount: 0.1, text: 'faktura a', payout: false },
      { date: '2026-06-02', amount: 0.2, text: 'faktura b', payout: false },
      { date: '2026-06-03', amount: 0, text: 'korekta', payout: false },
      { date: '2026-06-04', amount: -0.1, text: 'oplata', payout: false },
      { date: '2026-06-05', amount: -0.2, text: 'oplata', payout: false },
      { date: '2026-06-06', amount: 50, text: 'zwrot zus', payout: false },
      { date: '2026-06-07', amount: -23, text: 'przelew vat', payout: false },
    ]).get('2026-06')!;
    expect(flows).toMatchObject({ revenue: 50.3, costs: 0.3, payouts: 0 });
    expect([...flows.paid]).toEqual(['vat']);
  });

  it('counts a month without costs as zero, also across the year end', () => {
    const flows = new Map([['2026-11', { month: '2026-11', revenue: 0, costs: 1800 }]]);
    expect(monthlyCosts(flows, '2027-01', 0)).toBe(600);
    expect(monthlyCosts(new Map(), '2027-01', 1926.76)).toBe(1926.76);
  });

  it('covers payments exactly to the grosz and none from a negative balance', () => {
    const dues = [
      { date: '2027-01-20', amount: 0.1 },
      { date: '2027-01-25', amount: 0.2 },
    ];
    expect(coverage(dues, 0.3).map((d) => d.covered)).toEqual([true, true]);
    expect(coverage(dues, -1).map((d) => d.missing)).toEqual([0.1, 0.2]);
    expect(coverage([], 100)).toEqual([]);
    expect(safePayout(0, 0, 0)).toEqual({ buffer: 0, safe: 0 });
  });

  it('has no next installment once all are paid, and keeps 29 February in 2028', () => {
    const s = leaseStatus({ firstDue: '2027-12-31', months: 3, installment: 0.1, buyout: 0 }, '2028-03-31');
    expect(s).toMatchObject({ paid: 3, left: 0, rest: 0, next: null, end: '2028-02-29' });
    expect(s.dates).toEqual(['2027-12-31', '2028-01-31', '2028-02-29']);
    expect(
      leaseStatus({ firstDue: '2027-12-31', months: 3, installment: 0.1, buyout: 0 }, '2027-12-30').rest,
    ).toBe(0.3);
  });
});

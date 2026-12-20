import { describe, expect, it } from 'vitest';
import { businessOnly, ikzeBenefit, limitState, paidOf, payerOf, ppkSplit, taxOf, terms } from './relief.js';
import { OKI, RELIEF, reliefFor } from './relief-rules.js';

describe('limitState', () => {
  it('counts what is left within the limit', () => {
    expect(limitState(24_000, 28_260)).toEqual({
      limit: 28_260,
      paid: 24_000,
      left: 4_260,
      over: 0,
      share: 24_000 / 28_260,
    });
  });

  it('says how much went over, never a negative rest', () => {
    const s = limitState(30_000.1, 28_260);
    expect(s.left).toBe(0);
    expect(s.over).toBe(1_740.1);
    expect(s.share).toBeGreaterThan(1);
  });

  it('adds cents without float noise', () => {
    expect(limitState(0.1 + 0.2, 0.3)).toMatchObject({ left: 0, over: 0, share: 1 });
  });

  it('has no share without a limit and rounds to the grosz', () => {
    expect(limitState(100, 0)).toEqual({ limit: 0, paid: 100, left: 0, over: 100, share: 0 });
    expect(limitState(0.004, 0.006)).toEqual({ limit: 0.01, paid: 0, left: 0.01, over: 0, share: 0 });
  });
});

describe('paidOf', () => {
  it('takes the amount typed in over the counted one, also zero', () => {
    expect(paidOf(500, null)).toBe(500);
    expect(paidOf(500, 0)).toBe(0);
    expect(paidOf(500, 1200)).toBe(1200);
  });
});

describe('taxOf', () => {
  it('keeps a rate its form has and takes the first one otherwise', () => {
    expect(taxOf('lump', 8.5)).toEqual({ form: 'lump', rate: 8.5 });
    expect(taxOf('scale', 32)).toEqual({ form: 'scale', rate: 32 });
    expect(taxOf('scale', 19)).toEqual({ form: 'scale', rate: 12 });
    expect(taxOf('linear', null)).toEqual({ form: 'linear', rate: 19 });
    expect(taxOf('card', 12)).toEqual({ form: 'card', rate: 0 });
  });
  it('knows which forms only a business has', () => {
    expect((['scale', 'linear', 'lump', 'card'] as const).filter(businessOnly)).toEqual(['linear', 'card']);
  });
});

describe('ikzeBenefit', () => {
  it('is the deposits times the rate, up to the limit', () => {
    expect(ikzeBenefit(11_304, 11_304, 12)).toBe(1_356.48);
    expect(ikzeBenefit(11_304, 11_304, 32)).toBe(3_617.28);
    expect(ikzeBenefit(20_000, 11_304, 12)).toBe(1_356.48);
    expect(ikzeBenefit(0, 11_304, 19)).toBe(0);
  });
});

describe('payerOf', () => {
  it('keeps the payer recorded with the deposit', () => {
    expect(payerOf('employer', 'Wpłata podstawowa')).toBe('employer');
  });

  it('guesses from the description', () => {
    expect(payerOf(null, 'Wpłata pracodawcy - podstawowa')).toBe('employer');
    expect(payerOf(null, 'Dopłata roczna')).toBe('state');
    expect(payerOf(null, 'DOPŁATA POWITALNA')).toBe('state');
    expect(payerOf(null, 'Wpłata uczestnika')).toBe('self');
    expect(payerOf(null, '')).toBe('self');
  });
});

describe('ppkSplit', () => {
  it('splits deposits by payer for the year and since the start', () => {
    const s = ppkSplit(
      [
        { date: '2025-04-10', amount: 250, payer: null, comment: 'Dopłata powitalna' },
        { date: '2026-01-10', amount: 100, payer: 'self', comment: '' },
        { date: '2026-01-10', amount: 75.5, payer: 'employer', comment: '' },
        { date: '2026-02-10', amount: 100.1, payer: null, comment: 'wpłata' },
        { date: '2026-02-10', amount: -50, payer: null, comment: 'zwrot' },
      ],
      2026,
    );
    expect(s.year).toEqual({ self: 200.1, employer: 75.5, state: 0 });
    expect(s.total).toEqual({ self: 200.1, employer: 75.5, state: 250 });
  });
});

describe('terms', () => {
  it('lists the dates of a year in order with days from today', () => {
    const t = terms(2026, '2026-12-22', '2027-04-30');
    expect(t.map((x) => x.date)).toEqual(['2026-12-31', '2027-02-28', '2027-04-30']);
    expect(t.map((x) => x.about)).toEqual(['limits', 'taxes', 'taxes']);
    expect(t[0].days).toBe(9);
    expect(t[0].text).toContain('IKE i IKZE');
  });

  it('knows the last day of February in a leap year and past dates', () => {
    const t = terms(2023, '2026-12-22', '2024-04-30');
    expect(t[1].date).toBe('2024-02-29');
    expect(t.every((x) => x.days < 0)).toBe(true);
  });

  it('adds the start of OKI only in the year before it starts', () => {
    expect(terms(2026, '2026-12-22', '2027-04-30', '2027-01-01')).toHaveLength(4);
    expect(terms(2025, '2026-12-22', '2026-04-30', '2027-01-01')).toHaveLength(3);
  });
});

describe('relief rules', () => {
  it('has every year from 2020 with a source for each limit', () => {
    for (let year = 2020; year <= 2026; year++) {
      const r = reliefFor(year);
      expect(r, String(year)).toBeDefined();
      expect(r!.ike.limit).toBeGreaterThan(0);
      expect(r!.ikze.limit).toBeGreaterThan(0);
      expect(r!.ike.url).toMatch(/^https:\/\//);
      expect(r!.ikze.url).toMatch(/^https:\/\//);
      expect(r!.sources.length).toBeGreaterThan(0);
    }
  });

  it('keeps the IKE limit at 3 and IKZE at 1.2 times the same wage, the business one at 1.8', () => {
    for (const r of Object.values(RELIEF)) {
      const wage = r.ike.limit / 3;
      expect(Math.abs(r.ikze.limit - wage * 1.2), String(r.year)).toBeLessThan(1);
      if (r.ikze.business !== null) expect(Math.abs(r.ikze.business - wage * 1.8)).toBeLessThan(1);
    }
  });

  it('has no higher limit for a business before 2021', () => {
    expect(reliefFor(2020)!.ikze.business).toBeNull();
    expect(reliefFor(2021)!.ikze.business).not.toBeNull();
  });

  it('shows OKI only with an act in force', () => {
    if (OKI) expect(OKI.url).toMatch(/^https:\/\//);
  });
});

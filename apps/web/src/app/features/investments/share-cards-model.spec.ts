import { describe, expect, it } from 'vitest';
import {
  dayInWords,
  type PortfolioCardData,
  portfolioView,
  type PurchaseCardData,
  purchasePoints,
  purchaseView,
  type YearCardData,
  yearView,
} from './share-cards-model';

const nb = (s: string) => s.replaceAll(' ', ' ');
const TODAY = '2026-12-25';

const PORTFOLIO: PortfolioCardData = {
  covers: 'own',
  more: false,
  since: '2024-03-04',
  from: '2024-03-04',
  dates: ['2024-03-04', '2025-06-02', '2026-12-24'],
  rate: 0.314,
  line: [0, 0.12, 0.314],
  best: { month: '2025-04', rate: 0.052 },
  market: { symbol: 'VWCE.DE', name: 'Vanguard FTSE All-World', rate: 0.271, line: [0, 0.1, 0.271] },
  amounts: null,
};

const PURCHASE: PurchaseCardData = {
  name: 'Browar Północny',
  symbol: 'BRW.WA',
  date: '2025-02-03',
  end: null,
  priceDate: '2026-12-24',
  currency: 'PLN',
  paid: 48.2,
  price: 71.29,
  change: 0.479,
  prices: [
    { date: '2025-01-02', close: 45 },
    { date: '2025-02-03', close: 48.5 },
    { date: '2025-06-02', close: 40 },
    { date: '2026-12-23', close: 70 },
  ],
  amounts: null,
};

describe('portfolio card', () => {
  it('shows the time-weighted return since the start, in percent only', () => {
    const v = portfolioView(PORTFOLIO, { market: false, today: TODAY })!;
    expect(JSON.parse(nb(JSON.stringify(v.frame)))).toEqual({
      title: 'Mój portfel',
      lead: 'Zwrot od początku',
      number: '+31,4%',
      note: 'od marca 2024',
      facts: [
        ['Inwestuję', '2 lata i 9 miesięcy'],
        ['Najlepszy miesiąc', 'kwiecień +5,2%'],
      ],
    });
    expect(v.chart.lines).toEqual([{ values: PORTFOLIO.line, main: true, label: undefined }]);
    expect(nb(JSON.stringify(v))).not.toMatch(/zł|PLN/);
    expect(v.count(1)).toBe(v.frame.number);
    expect(nb(v.count(0.5))).toBe('+12,0%');
  });

  it('adds the line and the result of the market when switched on', () => {
    const v = portfolioView(PORTFOLIO, { market: true, today: TODAY })!;
    expect(v.frame.facts[1]).toEqual(['Rynek w tym czasie', '+27,1%']);
    expect(v.chart.lines.map((l) => l.label)).toEqual(['Mój portfel', 'Rynek, fundusz VWCE']);
  });

  it('shows a loss with a minus, not as a gain', () => {
    const v = portfolioView(
      { ...PORTFOLIO, rate: -0.123, line: [0, -0.05, -0.123] },
      { market: false, today: TODAY },
    )!;
    expect(v.frame.number).toBe('−12,3%');
    expect(v.alt).toContain('−12,3%');
  });

  it('offers no market while the fund has no quotes', () => {
    const data = { ...PORTFOLIO, market: { ...PORTFOLIO.market!, rate: null, line: null } };
    const v = portfolioView(data, { market: true, today: TODAY })!;
    expect(v.chart.lines).toHaveLength(1);
    expect(v.frame.facts[1]![0]).toBe('Najlepszy miesiąc');
  });

  it('draws a short history of one day', () => {
    const v = portfolioView(
      { ...PORTFOLIO, since: TODAY, from: TODAY, dates: [TODAY], rate: 0, line: [0], best: null },
      { market: false, today: TODAY },
    )!;
    expect(v.frame.number).toBe('0,0%');
    expect(nb(v.frame.facts[0]![1])).toBe('0 miesięcy');
  });

  it('is empty without a history', () => {
    expect(
      portfolioView(
        { ...PORTFOLIO, dates: [], rate: null, line: [], from: null },
        { market: false, today: TODAY },
      ),
    ).toBeNull();
  });

  it('shows amounts only when they came, with a range of the chart', () => {
    const v = portfolioView(
      {
        ...PORTFOLIO,
        from: '2026-01-02',
        amounts: {
          currency: 'PLN',
          result: -1234.4,
          gain: [0, -500, -1234.4],
          market: { result: 2100, gain: [0, 1, 2100] },
        },
      },
      { market: true, today: TODAY },
    )!;
    expect(nb(v.frame.number)).toBe('−1 234 zł');
    expect(nb(v.count(0.5))).toBe('−500 zł');
    expect(v.frame.lead).toBe('Wynik w tym okresie');
    expect(v.frame.note).toBe('od stycznia 2026');
    expect(nb(v.frame.facts[1]![1])).toBe('+2 100 zł');
    expect(v.chart.lines[0]!.values).toEqual([0, -500, -1234.4]);
    expect(nb(v.chart.axis(-1000))).toBe('−1 000');
  });

  it('says the return of the range picked on the chart', () => {
    const v = portfolioView({ ...PORTFOLIO, from: '2026-01-02' }, { market: false, today: TODAY })!;
    expect(v.frame.lead).toBe('Zwrot w tym okresie');
  });

  it('says the result since the start with amounts and no market', () => {
    const v = portfolioView(
      { ...PORTFOLIO, amounts: { currency: 'PLN', result: 500, gain: [0, 200, 500], market: null } },
      { market: false, today: TODAY },
    )!;
    expect(v.frame.lead).toBe('Wynik od początku');
    expect(v.chart.lines).toEqual([{ values: [0, 200, 500], main: true, label: undefined }]);
  });
});

describe('purchase card', () => {
  it('shows the price paid, the price now and the change, in percent only', () => {
    const v = purchaseView(PURCHASE);
    expect(v.frame.title).toBe('Browar Północny');
    expect(v.frame.lead).toBe('Zmiana ceny od zakupu');
    expect(v.frame.number).toBe('+47,9%');
    expect(v.count(0)).toBe('0,0%');
    expect(v.count(1)).toBe('+47,9%');
    expect(nb(v.count(0.5))).toBe('+14,1%');
    expect(v.frame.note).toBe('od 3 lutego 2025');
    expect(v.frame.facts.map(([k, x]) => [k, nb(x)])).toEqual([
      ['Cena przy zakupie', '48,20 zł'],
      ['Cena dziś', '71,29 zł'],
    ]);
    expect(v.chart.mark).toEqual({ index: 1, label: 'Zakup' });
    expect(v.chart.before).toBe(1);
  });

  it('puts the price paid on the day of the purchase and the price now at the end', () => {
    const { points, bought } = purchasePoints(PURCHASE);
    expect(points.map((p) => p.date)).toEqual([
      '2025-01-02',
      '2025-02-03',
      '2025-06-02',
      '2026-12-23',
      '2026-12-24',
    ]);
    expect(points[bought]!.close).toBe(48.2);
    expect(points.at(-1)!.close).toBe(71.29);
    expect(purchaseView(PURCHASE).chart.lines[0]!.values[bought]).toBe(0);
  });

  it('ends on the day of the last sale when all of it is sold', () => {
    const v = purchaseView({
      ...PURCHASE,
      end: '2025-06-02',
      priceDate: '2025-06-02',
      price: 41,
      change: -0.149,
    });
    expect(v.frame.number).toBe('−14,9%');
    expect(v.frame.note).toBe('od 3 lutego 2025 do 2 czerwca 2025');
    expect(v.frame.facts[1]![0]).toBe('Cena przy sprzedaży');
    expect(v.chart.dates.at(-1)).toBe('2025-06-02');
    expect(v.chart.lines[0]!.values.at(-1)).toBeCloseTo(41 / 48.2 - 1, 10);
  });

  it('copes with a purchase of today without quotes', () => {
    const v = purchaseView({ ...PURCHASE, priceDate: PURCHASE.date, price: 48.2, change: 0, prices: [] });
    expect(v.chart.dates).toEqual(['2025-02-03']);
    expect(v.frame.number).toBe('0,0%');
  });

  it('names the sale price with amounts once all of it is sold', () => {
    const v = purchaseView({
      ...PURCHASE,
      end: '2025-06-02',
      price: 41,
      amounts: { quantity: 100, value: 0, result: -720, resultPct: -0.149 },
    });
    expect(v.frame.facts[1]!.map(nb)).toEqual(['Cena przy sprzedaży', '41,00 zł']);
  });

  it('draws a flat line when the price paid is unknown', () => {
    const v = purchaseView({ ...PURCHASE, paid: 0, change: null });
    expect(v.frame.number).toBe('0,0%');
    expect(new Set(v.chart.lines[0]!.values)).toEqual(new Set([0]));
  });

  it('names quantity, value and result only with amounts', () => {
    const v = purchaseView({
      ...PURCHASE,
      amounts: { quantity: 100, value: 7129, result: 2309, resultPct: 0.479 },
    });
    expect(v.frame.lead).toBe('Wynik na tym zakupie');
    expect(nb(v.frame.number)).toBe('+2 309 zł');
    expect(nb(v.count(0.5))).toBe('+1 155 zł');
    expect(v.frame.facts.map(([k, x]) => [k, nb(x)])).toEqual([
      ['Kupione', '100 szt. po 48,20 zł'],
      ['Warte dziś', '7 129 zł'],
    ]);
  });
});

it('writes a day in words for any reader', () => {
  expect(dayInWords('2026-12-05')).toBe('5 grudnia 2026');
});

describe('year card', () => {
  const FULL: YearCardData = {
    covers: 'own',
    more: false,
    year: '2025',
    from: '2025-01-02',
    to: '2025-12-31',
    rate: 0.123,
    months: Array.from({ length: 12 }, (_, i) => ({
      month: `2025-${String(i + 1).padStart(2, '0')}`,
      rate: i === 3 ? 0.052 : 0.01,
    })),
    bought: 11,
    amounts: null,
  };

  it('shows the rate of a whole year, its twelve months, the best one and the months with a purchase', () => {
    const v = yearView(FULL, TODAY)!;
    expect(v.frame.title).toBe('Mój rok 2025');
    expect(v.frame.lead).toBe('Zwrot z portfela');
    expect(v.frame.number).toBe('+12,3%');
    expect(v.frame.note).toBe('od stycznia do grudnia');
    expect(v.frame.facts).toEqual([
      ['Najlepszy miesiąc', 'kwiecień +5,2%'],
      ['Miesiące z zakupem', '11 z 12'],
    ]);
    expect(v.bars.values).toHaveLength(12);
    expect(v.bars.values[3]).toBe(0.052);
    expect(v.alt).toBe('Mój rok 2025: +12,3%, od stycznia do grudnia.');
    expect(v.count(0)).toBe('0,0%');
    expect(nb(v.count(0.5))).toBe('+6,2%');
    expect(v.count(1)).toBe(v.frame.number);
  });

  it('keeps only the months of a year in progress begun midway and says from when', () => {
    const v = yearView(
      {
        ...FULL,
        year: '2026',
        from: '2026-03-02',
        to: '2026-12-24',
        rate: 0.02,
        months: [
          { month: '2026-03', rate: 0.01 },
          { month: '2026-12', rate: 0.01 },
        ],
        bought: 1,
      },
      TODAY,
    )!;
    expect(v.frame.note).toBe('od marca do 24 grudnia');
    expect(v.bars.values.filter((x) => x !== null)).toHaveLength(2);
    expect(v.bars.values[0]).toBeNull();
    expect(v.bars.values[2]).toBe(0.01);
    expect(v.frame.facts[1]).toEqual(['Miesiące z zakupem', '1 z 2']);
  });

  it('names the smallest loss the best month of a year with losses only', () => {
    const v = yearView(
      {
        ...FULL,
        rate: -0.2,
        months: [
          { month: '2025-01', rate: -0.05 },
          { month: '2025-02', rate: -0.01 },
          { month: '2025-03', rate: -0.08 },
        ],
      },
      TODAY,
    )!;
    expect(nb(v.frame.number)).toBe('−20,0%');
    expect(nb(v.frame.facts[0]![1])).toBe('luty −1,0%');
    expect(v.frame.note).toBe('od stycznia do grudnia');
  });

  it('shows the change of the result with amounts, as the results page does', () => {
    const v = yearView(
      {
        ...FULL,
        months: FULL.months.slice(0, 2),
        amounts: { currency: 'PLN', result: 1234.4, months: [-200, 1434.4] },
      },
      TODAY,
    )!;
    expect(v.frame.lead).toBe('Wynik portfela');
    expect(nb(v.frame.number)).toBe('+1 234 zł');
    expect(nb(v.frame.facts[0]![1])).toBe('luty +1 434 zł');
    expect(v.bars.values.slice(0, 2)).toEqual([-200, 1434.4]);
    expect(nb(v.count(0.5))).toBe('+617 zł');
  });

  it('has no card for a year without months', () => {
    expect(yearView({ ...FULL, months: [], rate: null, from: null, to: null }, TODAY)).toBeNull();
  });
});

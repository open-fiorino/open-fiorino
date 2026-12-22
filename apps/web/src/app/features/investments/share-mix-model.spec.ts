import { describe, expect, it } from 'vitest';
import {
  currencyLine,
  fitCurrencies,
  fitPositions,
  leadOf,
  type MixCardData,
  mixAlt,
  mixFacts,
  mixText,
  mixView,
  monthsBetween,
  wholePercents,
} from './share-mix-model';

const nb = (s: string) => s.replaceAll('\u00a0', ' ');

const position = (
  symbol: string,
  name: string,
  share: number,
  assetClass: 'stock' | 'fund' | 'bond' = 'fund',
) => ({
  symbol,
  name,
  assetClass,
  share,
});

const DATA: MixCardData = {
  covers: 'own',
  more: true,
  since: '2024-03-10',
  plan: true,
  classes: [
    { key: 'stock', share: 0.71, target: 70 },
    { key: 'fund', share: 0, target: 0 },
    { key: 'bond', share: 0.26, target: 25 },
    { key: 'cash', share: 0.03, target: 5 },
  ],
  positions: [
    position('VWCE.DE', 'Akcje z całego świata', 0.52, 'stock'),
    position('EDO0434', 'Obligacje skarbowe', 0.26, 'bond'),
    position('ETFBW20TR.PL', 'Akcje polskie', 0.19, 'stock'),
    { symbol: '', name: '', assetClass: 'cash', share: 0.03 },
  ],
  currencies: [
    { key: 'EUR', share: 0.524 },
    { key: 'PLN', share: 0.476 },
  ],
};

describe('wholePercents', () => {
  it('rounds to whole percents that still add up to 100', () => {
    expect(wholePercents([0.333, 0.333, 0.334])).toEqual([33, 33, 34]);
    expect(wholePercents([0.125, 0.125, 0.75])).toEqual([13, 12, 75]);
    expect(wholePercents([0.004, 0.996])).toEqual([0, 100]);
  });

  it('gives the rest to the largest remainders, the first on a tie', () => {
    expect(wholePercents([0.205, 0.205, 0.59])).toEqual([21, 20, 59]);
  });

  it('keeps zeros and nothing for nothing', () => {
    expect(wholePercents([0, 0])).toEqual([0, 0]);
    expect(wholePercents([])).toEqual([]);
    expect(wholePercents([-0.1, 1])).toEqual([0, 100]);
  });
});

describe('fitPositions', () => {
  const many = Array.from({ length: 9 }, (_, i) => position(`S${i}`, `Fundusz ${i}`, (9 - i) / 45));

  it('keeps every position that fits', () => {
    expect(fitPositions(many.slice(0, 6), 6).rest).toBeNull();
  });

  it('puts what does not fit into one rest, largest first', () => {
    const { shown, rest } = fitPositions([...many].reverse(), 6);
    expect(shown.map((p) => p.symbol)).toEqual(['S0', 'S1', 'S2', 'S3', 'S4']);
    expect(rest!.count).toBe(4);
    expect(rest!.share).toBeCloseTo((4 + 3 + 2 + 1) / 45, 10);
  });

  it('leaves out what is not held', () => {
    expect(fitPositions([position('A', 'A', 0), position('B', 'B', 1)]).shown.map((p) => p.symbol)).toEqual([
      'B',
    ]);
  });
});

describe('monthsBetween', () => {
  it('counts a month only when its day has come', () => {
    expect(monthsBetween('2024-03-10', '2026-12-09')).toBe(32);
    expect(monthsBetween('2024-03-10', '2026-12-10')).toBe(33);
    expect(monthsBetween('2026-12-10', '2026-12-01')).toBe(0);
  });
});

describe('mixView', () => {
  it('leads with the largest class and its plan', () => {
    const v = mixView(DATA, '2026-12-25')!;
    expect(v.lead).toBe('stock');
    expect(v.percent).toBe(71);
    expect(v.plan).toBe(70);
    expect(leadOf(v.lead)).toBe('Udział akcji');
    expect(v.classes.map((c) => c.key)).toEqual(['stock', 'bond', 'cash']);
    expect(v.months).toBe(33);
  });

  it('names positions by name and short symbol, and cash by its class', () => {
    const v = mixView(DATA, '2026-12-25')!;
    expect(v.positions).toEqual([
      { name: 'Akcje z całego świata', symbol: 'VWCE', assetClass: 'stock', percent: 52 },
      { name: 'Obligacje skarbowe', symbol: 'EDO0434', assetClass: 'bond', percent: 26 },
      { name: 'Akcje polskie', symbol: 'ETFBW20TR', assetClass: 'stock', percent: 19 },
      { name: 'Gotówka', symbol: '', assetClass: 'cash', percent: 3 },
    ]);
  });

  it('shows a symbol alone when there is no other name', () => {
    const v = mixView(
      { ...DATA, positions: [position('AAA.PL', '', 0.6), position('BBB.PL', 'BBB', 0.4)] },
      '2026-12-25',
    )!;
    expect(v.positions.map((p) => [p.name, p.symbol])).toEqual([
      ['AAA', ''],
      ['BBB', ''],
    ]);
  });

  it('groups what does not fit into "Pozostałe" with its count, so the rows still add up to 100%', () => {
    const positions = Array.from({ length: 8 }, (_, i) => position(`F${i}`, `Fundusz ${i}`, 0.125));
    const v = mixView({ ...DATA, positions }, '2026-12-25')!;
    expect(v.positions).toHaveLength(6);
    expect(v.positions.at(-1)).toMatchObject({ name: 'Pozostałe', assetClass: null, percent: 37 });
    expect(nb(v.positions.at(-1)!.symbol)).toBe('3 pozycje');
    expect(v.positions.reduce((s, p) => s + p.percent, 0)).toBe(100);
  });

  it('leaves the plan out without one, with no made-up values', () => {
    const v = mixView(
      { ...DATA, plan: false, classes: DATA.classes.map((c) => ({ ...c, target: null })) },
      '2026-12-25',
    )!;
    expect(v.plan).toBeNull();
    expect(v.classes.every((c) => c.plan === null)).toBe(true);
    expect(mixText(v, 'classes')).not.toContain('plan');
  });

  it('ignores targets while there is no plan', () => {
    expect(mixView({ ...DATA, plan: false }, '2026-12-25')!.plan).toBeNull();
  });

  it('leaves the currencies out when one is unknown', () => {
    const v = mixView({ ...DATA, currencies: null }, '2026-12-25')!;
    expect(v.currencies).toBeNull();
    expect(mixFacts(v).map(([k]) => k)).toEqual(['Inwestuję']);
  });

  it('leaves the time out without a first operation', () => {
    const v = mixView({ ...DATA, since: null }, '2026-12-25')!;
    expect(v.months).toBeNull();
    expect(mixFacts(v)).toEqual([['Waluty', '52% EUR, 48% PLN']]);
  });

  it('names at most two currencies and sums the rest as other', () => {
    const currencies = ['EUR', 'PLN', 'USD', 'GBP', 'CHF'].map((key) => ({ key, share: 0.2 }));
    expect(mixView({ ...DATA, currencies }, '2026-12-25')!.currencies).toEqual([
      { key: 'EUR', percent: 20 },
      { key: 'PLN', percent: 20 },
      { key: 'inne', percent: 60 },
    ]);
    const three = fitCurrencies([
      { key: 'USD', share: 0.1 },
      { key: 'PLN', share: 0.6 },
      { key: 'EUR', share: 0.3 },
    ]);
    expect(currencyLine(three)).toBe('60% PLN, 30% EUR, 10% inne');
    expect(
      fitCurrencies([
        { key: 'PLN', share: 1 },
        { key: 'EUR', share: 0 },
      ]),
    ).toEqual([{ key: 'PLN', percent: 100 }]);
  });

  it('is empty when nothing is held', () => {
    expect(
      mixView({ ...DATA, classes: DATA.classes.map((c) => ({ ...c, share: 0 })) }, '2026-12-25'),
    ).toBeNull();
  });
});

describe('mixText', () => {
  const v = mixView(DATA, '2026-12-25')!;

  it('has the shares and the plan, and the positions on demand', () => {
    expect(nb(mixText(v, 'positions'))).toBe(
      [
        'Inwestuję: 2 lata i 9 miesięcy',
        'Waluty: 52% EUR, 48% PLN',
        '',
        'Akcje: 71% (plan 70%)',
        'Obligacje: 26% (plan 25%)',
        'Gotówka: 3% (plan 5%)',
        '',
        'Pozycje:',
        '- Akcje z całego świata (VWCE): 52%',
        '- Obligacje skarbowe (EDO0434): 26%',
        '- Akcje polskie (ETFBW20TR): 19%',
        '- Gotówka: 3%',
      ].join('\n'),
    );
    expect(mixText(v, 'classes')).not.toContain('Pozycje');
  });

  it('has no amounts', () => {
    expect(mixText(v, 'positions')).not.toMatch(/zł|\d[  ]\d{3}/);
  });

  it('starts with the classes when no fact is known', () => {
    const bare = mixView({ ...DATA, since: null, currencies: null }, '2026-12-25')!;
    expect(mixText(bare, 'classes').split('\n')[0]).toBe('Akcje: 71% (plan 70%)');
  });
});

describe('the rest', () => {
  it('says what the picture shows and writes currencies', () => {
    expect(mixAlt(mixView(DATA, '2026-12-25')!)).toBe(
      'Skład portfela w procentach: Akcje 71%, Obligacje 26%, Gotówka 3%.',
    );
    expect(currencyLine([{ key: 'EUR', percent: 58 }])).toBe('58% EUR');
  });
});

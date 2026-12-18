import { describe, expect, it } from 'vitest';
import { categorize, findTransfers, normalizeText, suggestPattern, withOccurrence } from './engine.js';

const row = (description: string, amount = -10, date = '2026-12-01') => ({
  date,
  amount,
  description,
  counterparty: '',
});

describe('normalizeText', () => {
  it('drops case, Polish marks and punctuation', () => {
    expect(normalizeText('  ŻABKA*Z1234 Łódź ')).toBe('zabka z1234 lodz');
  });
});

describe('withOccurrence', () => {
  it('numbers identical rows of one file', () => {
    const rows = withOccurrence([row('Kawa'), row('Kawa'), row('Chleb'), row('KAWA')]);
    expect(rows.map((r) => r.occurrence)).toEqual([1, 2, 1, 3]);
    expect(rows[0].fingerprint).toBe(rows[1].fingerprint);
    expect(rows[0].fingerprint).not.toBe(rows[2].fingerprint);
  });

  it('gives the same keys to the same file read twice', () => {
    const file = [row('Kawa'), row('Kawa'), row('Kawa', -10, '2026-12-02')];
    const keys = (rs: typeof file) => withOccurrence(rs).map((r) => `${r.fingerprint}:${r.occurrence}`);
    expect(keys(file)).toEqual(keys([...file]));
    expect(new Set(keys(file)).size).toBe(3);
  });
});

describe('suggestPattern', () => {
  it.each([
    ['ZABKA Z1234 WARSZAWA', '', 'zabka'],
    ['PAYPAL *STEAM', '', 'paypal steam'],
    ['Przelew BLIK na telefon', '', 'telefon'],
    ['Czynsz 12/2026', 'Spółdzielnia Przykład', 'spoldzielnia przyklad'],
    ['Biedronka 1234 Kraków', '', 'biedronka'],
  ])('%s / %s -> %s', (d, c, p) => expect(suggestPattern(d, c)).toBe(p));
});

describe('categorize', () => {
  const rules = [
    { id: 1, pattern: 'paypal', categoryId: 10 },
    { id: 2, pattern: 'paypal steam', categoryId: 20 },
    { id: 3, pattern: 'zabka', categoryId: 30 },
    { id: 4, pattern: 'żabka', categoryId: 40 },
  ];
  it('takes the longest matching pattern', () => {
    expect(categorize('PAYPAL *STEAM 123', '', rules)).toBe(20);
    expect(categorize('PAYPAL *ALLEGRO', '', rules)).toBe(10);
  });
  it('matches whole words only and ignores Polish marks', () => {
    expect(categorize('Zabkaxyz', '', rules)).toBeNull();
    expect(categorize('Karta', 'Żabka Polska', rules)).toBe(40);
  });
  it('returns null when nothing matches', () => expect(categorize('Czynsz', '', rules)).toBeNull());
});

describe('findTransfers', () => {
  const tx = (id: number, accountId: number, date: string, amount: number, counterAccount = '') => ({
    id,
    accountId,
    date,
    amount,
    counterAccount,
  });
  const own = new Map([
    [1, '11111111111111111111111111'],
    [2, '22222222222222222222222222'],
  ]);

  it('pairs an outflow with an equal inflow in another own account within 3 days', () => {
    const found = findTransfers(
      [tx(1, 1, '2026-12-01', -500), tx(2, 2, '2026-12-03', 500), tx(3, 1, '2026-12-02', -40)],
      own,
    );
    expect([...found].sort((a, b) => a - b)).toEqual([1, 2]);
  });

  it('does not pair within one account, across more than 3 days or different amounts', () => {
    expect(
      findTransfers(
        [
          tx(1, 1, '2026-12-01', -500),
          tx(2, 1, '2026-12-01', 500),
          tx(3, 2, '2026-12-08', 500),
          tx(4, 2, '2026-12-01', 499.99),
        ],
        own,
      ).size,
    ).toBe(0);
  });

  it('uses each inflow once and prefers the closest day', () => {
    const found = findTransfers(
      [tx(1, 1, '2026-12-01', -100), tx(2, 1, '2026-12-05', -100), tx(3, 2, '2026-12-05', 100)],
      own,
    );
    expect([...found].sort((a, b) => a - b)).toEqual([2, 3]);
  });

  it('marks a row whose other side is an own account number', () => {
    expect([...findTransfers([tx(1, 1, '2026-12-01', -300, '22222222222222222222222222')], own)]).toEqual([
      1,
    ]);
    expect(findTransfers([tx(1, 1, '2026-12-01', -300, '11111111111111111111111111')], own).size).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  cleanTags,
  findTransfers,
  pairTransfers,
  partnerOf,
  normalizeText,
  categoryProposer,
  splitError,
  personalLines,
  revealDay,
  ruleFinder,
  searchable,
  suggestPattern,
  withOccurrence,
} from './engine.js';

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

  it('also gives a row the key it had under the description an earlier version saved', () => {
    const earlier = withOccurrence([row('*1111'), row('Kawa'), row('*2222'), row('*1111')]);
    const now = withOccurrence([
      { ...row(''), formerly: '*1111' },
      row('Kawa'),
      { ...row(''), formerly: '*2222' },
      { ...row(''), formerly: '*1111' },
    ]);
    expect(now.map((r) => r.occurrence)).toEqual([1, 1, 2, 3]);
    expect(now.map((r) => [r.formerFingerprint, r.formerOccurrence])).toEqual(
      earlier.map((r, i) => (i === 1 ? [undefined, undefined] : [r.fingerprint, r.occurrence])),
    );
  });
});

describe('suggestPattern', () => {
  it.each([
    ['ZABKA Z1234 WARSZAWA', '', 'zabka'],
    ['PAYPAL *STEAM', '', 'paypal steam'],
    ['Przelew BLIK na telefon', '', 'telefon'],
    ['Czynsz 12/2026', 'Spółdzielnia Przykład', 'spoldzielnia przyklad'],
    ['Biedronka 1234 Kraków', '', 'biedronka'],
    ['1234 Orlen 5678', '', 'orlen'],
    ['Przelew 12/2026', '', 'przelew 12 2026'],
    ['', '', ''],
  ])('%s / %s -> %s', (d, c, p) => expect(suggestPattern(d, c)).toBe(p));
});

describe('ruleFinder', () => {
  const categorize = (d: string, c: string, rules: Parameters<typeof ruleFinder>[0]) =>
    ruleFinder(rules)(searchable(d, c));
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

  it('keeps the better rule found earlier', () => {
    const reversed = [...rules].reverse();
    expect(categorize('PAYPAL *STEAM', '', reversed)).toBe(20);
    expect(categorize('Żabka', '', reversed)).toBe(40);
  });

  it('skips a rule whose pattern has no letters', () => {
    expect(categorize('Zakupy - sklep', '', [{ id: 9, pattern: ' - ', categoryId: 90 }])).toBeNull();
  });
});

describe('findTransfers', () => {
  const tx = (id: number, accountId: number, date: string, amount: number, counterAccount = '') => ({
    id,
    accountId,
    date,
    amount,
    counterAccount,
  });
  const own = [
    { id: 1, number: '11111111111111111111111111', owner: 7 },
    { id: 2, number: '22222222222222222222222222', owner: 7 },
  ];

  it('pairs an outflow with an equal inflow in another own account within 3 days', () => {
    const found = findTransfers(
      [tx(1, 1, '2026-12-01', -500), tx(2, 2, '2026-12-03', 500), tx(3, 1, '2026-12-02', -40)],
      own,
    );
    expect([...found].sort((a, b) => a[0] - b[0])).toEqual([
      [1, 2],
      [2, 1],
    ]);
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
    expect([...found].sort((a, b) => a[0] - b[0])).toEqual([
      [2, 2],
      [3, 1],
    ]);
  });

  it('pairs within 3 days across the year end and the clock-change days', () => {
    const pairs = (rows: ReturnType<typeof tx>[]) =>
      [...findTransfers(rows, own)].sort((a, b) => a[0] - b[0]);
    expect(pairs([tx(1, 1, '2026-12-30', -500), tx(2, 2, '2027-01-02', 500)])).toEqual([
      [1, 2],
      [2, 1],
    ]);
    expect(pairs([tx(1, 1, '2026-12-30', -500), tx(2, 2, '2027-01-03', 500)])).toEqual([]);
    expect(pairs([tx(1, 1, '2026-03-28', -0.3), tx(2, 2, '2026-03-31', 0.1 + 0.2)])).toEqual([
      [1, 2],
      [2, 1],
    ]);
    expect(pairs([tx(1, 1, '2026-10-24', -20), tx(2, 2, '2026-10-28', 20)])).toEqual([]);
  });

  it('pairs nothing without rows', () => expect(findTransfers([], own).size).toBe(0));

  it('gives one inflow to the first of two equal outflows on one day', () => {
    const found = findTransfers(
      [tx(5, 1, '2026-12-31', -100), tx(4, 1, '2026-12-31', -100), tx(6, 2, '2027-01-01', 100)],
      own,
    );
    expect([...found].sort((a, b) => a[0] - b[0])).toEqual([
      [4, 2],
      [6, 1],
    ]);
  });

  it('marks a row whose other side is an own account number', () => {
    expect([...findTransfers([tx(1, 1, '2026-12-01', -300, '22222222222222222222222222')], own)]).toEqual([
      [1, 2],
    ]);
    expect(findTransfers([tx(1, 1, '2026-12-01', -300, '11111111111111111111111111')], own).size).toBe(0);
  });

  describe('when two people keep accounts with one number', () => {
    const shared = '22222222222222222222222222';
    const accounts = (copy: { id: number; owner: number | null }) => [
      ...own,
      { id: copy.id, number: shared, owner: copy.owner },
    ];

    it('takes the account of the same owner, whichever comes first', () => {
      const row = [tx(1, 1, '2026-12-01', -300, shared)];
      expect([...findTransfers(row, accounts({ id: 9, owner: 8 }))]).toEqual([[1, 2]]);
      expect([...findTransfers(row, [{ id: 9, number: shared, owner: 8 }, ...own])]).toEqual([[1, 2]]);
      expect([
        ...findTransfers(
          [tx(1, 9, '2026-12-01', -300, '11111111111111111111111111')],
          accounts({ id: 9, owner: 8 }),
        ),
      ]).toEqual([[1, 1]]);
    });

    it('does not mark a row sent to its own number kept by someone else too', () => {
      const one = '11111111111111111111111111';
      const all = [...own, { id: 9, number: one, owner: 8 }];
      expect(findTransfers([tx(1, 1, '2026-12-01', -300, one)], all).size).toBe(0);
    });

    it('takes the oldest account when no owner matches', () => {
      const row = [tx(1, 3, '2026-12-01', -300, shared)];
      const all = [
        ...accounts({ id: 9, owner: 8 }),
        { id: 3, number: '33333333333333333333333333', owner: null },
      ];
      expect([...findTransfers(row, all)]).toEqual([[1, 2]]);
    });

    it('pairs equal amounts with the account of the same owner', () => {
      const rows = [tx(1, 1, '2026-12-01', -500), tx(3, 9, '2026-12-02', 500), tx(2, 2, '2026-12-02', 500)];
      expect([...findTransfers(rows, accounts({ id: 9, owner: 8 }))].sort((a, b) => a[0] - b[0])).toEqual([
        [1, 2],
        [2, 1],
      ]);
    });
  });
});

describe('pairTransfers', () => {
  const tx = (
    id: number,
    accountId: number,
    date: string,
    amount: number,
    more: { counterAccount?: string; waitsFor?: number } = {},
  ) => ({ id, accountId, date, amount, counterAccount: '', ...more });
  const own = [
    { id: 1, number: '11111111111111111111111111', owner: 7, book: 'home' },
    { id: 2, number: '22222222222222222222222222', owner: 7, book: 'home' },
    { id: 3, number: '33333333333333333333333333', owner: 7, book: 'business' },
  ];
  const sorted = (m: Map<number, unknown>) => [...m].sort((a, b) => a[0] - b[0]);

  it('names the row on each side', () => {
    expect(sorted(pairTransfers([tx(1, 1, '2026-12-01', -500), tx(2, 2, '2026-12-02', 500)], own))).toEqual([
      [1, { account: 2, partner: 2 }],
      [2, { account: 1, partner: 1 }],
    ]);
  });

  it('pairs amounts that repeat on one day one to one', () => {
    const rows = [
      tx(1, 1, '2026-12-01', -100),
      tx(2, 1, '2026-12-01', -100),
      tx(3, 2, '2026-12-01', 100),
      tx(4, 2, '2026-12-01', 100),
    ];
    expect(sorted(pairTransfers(rows, own))).toEqual([
      [1, { account: 2, partner: 3 }],
      [2, { account: 2, partner: 4 }],
      [3, { account: 1, partner: 1 }],
      [4, { account: 1, partner: 2 }],
    ]);
  });

  it('keeps an own account number without a row on the other side', () => {
    const row = tx(1, 1, '2026-12-01', -300, { counterAccount: own[1]!.number });
    expect(sorted(pairTransfers([row], own))).toEqual([[1, { account: 2, partner: null }]]);
  });

  it('pairs a number only with a row of that account', () => {
    const rows = [
      tx(1, 1, '2026-12-01', -300, { counterAccount: own[1]!.number }),
      tx(2, 3, '2026-12-01', 300),
    ];
    expect(sorted(pairTransfers(rows, own))).toEqual([[1, { account: 2, partner: null }]]);
  });

  it('does not pair the books of the home and a business by amounts', () => {
    expect(pairTransfers([tx(1, 1, '2026-12-01', -300), tx(2, 3, '2026-12-01', 300)], own).size).toBe(0);
  });

  it('pairs a row waiting for an account with a new row there, also across books', () => {
    const rows = [
      tx(1, 1, '2026-12-01', -300, { waitsFor: 3 }),
      tx(2, 2, '2026-12-01', 300),
      tx(3, 3, '2026-12-03', 300),
    ];
    expect(sorted(pairTransfers(rows, own))).toEqual([
      [1, { account: 3, partner: 3 }],
      [3, { account: 1, partner: 1 }],
    ]);
  });

  it('leaves out a waiting row that found nothing', () => {
    expect(pairTransfers([tx(1, 1, '2026-12-01', -300, { waitsFor: 2 })], own).size).toBe(0);
  });
});

describe('partnerOf', () => {
  const row = (id: number, accountId: number, date: string, amount: number) => ({
    id,
    accountId,
    date,
    amount,
  });

  it('takes the opposite amount in the chosen account, the closest day first', () => {
    const rows = [
      row(1, 2, '2026-12-04', 100),
      row(2, 2, '2026-12-02', 100),
      row(3, 3, '2026-12-01', 100),
      row(4, 2, '2026-12-01', -100),
    ];
    expect(partnerOf({ date: '2026-12-01', amount: -100 }, 2, rows)).toBe(2);
  });

  it('takes the older of two equal rows of one day', () => {
    const rows = [row(8, 2, '2026-12-01', 100), row(5, 2, '2026-12-01', 100)];
    expect(partnerOf({ date: '2026-12-01', amount: -100 }, 2, rows)).toBe(5);
  });

  it('finds nothing more than 3 days away or in another amount', () => {
    const rows = [row(1, 2, '2026-12-05', 100), row(2, 2, '2026-12-01', 99.99)];
    expect(partnerOf({ date: '2026-12-01', amount: -100 }, 2, rows)).toBeNull();
  });
});

describe('splitError', () => {
  it('accepts parts that sum to the amount to the grosz', () => {
    expect(
      splitError(-150, [
        { categoryId: 1, amount: -100.1 },
        { categoryId: 2, amount: -49.9 },
      ]),
    ).toBeNull();
    expect(
      splitError(0.3, [
        { categoryId: 1, amount: 0.1 },
        { categoryId: 2, amount: 0.2 },
      ]),
    ).toBeNull();
  });

  it('adds many small parts in grosze', () => {
    const tenths = Array.from({ length: 10 }, (_, i) => ({ categoryId: i, amount: -0.1 }));
    expect(splitError(-1, tenths)).toBeNull();
    expect(splitError(-1.01, tenths)).toBe('Części są mniejsze od kwoty transakcji o 0,01 zł.');
    expect(splitError(-0.99, tenths)).toBe('Części są większe od kwoty transakcji o 0,01 zł.');
  });

  it('refuses a part that rounds to zero grosze', () => {
    expect(
      splitError(10, [
        { categoryId: 1, amount: 10 },
        { categoryId: 2, amount: 0.004 },
      ]),
    ).toBe('Każda część wpływu to kwota większa od zera.');
  });

  it('says how much is missing or too much', () => {
    const one = { categoryId: 1, amount: -100 };
    expect(splitError(-150, [one, { categoryId: 2, amount: -40 }])).toBe(
      'Części są mniejsze od kwoty transakcji o 10,00 zł.',
    );
    expect(splitError(-150, [one, { categoryId: 2, amount: -60.5 }])).toBe(
      'Części są większe od kwoty transakcji o 10,50 zł.',
    );
  });

  it('needs two parts with the sign of the transaction', () => {
    expect(splitError(-150, [{ categoryId: 1, amount: -150 }])).toMatch(/dwie/);
    expect(
      splitError(-150, [
        { categoryId: 1, amount: -160 },
        { categoryId: 2, amount: 10 },
      ]),
    ).toMatch(/mniejsza od zera/);
    expect(
      splitError(50, [
        { categoryId: 1, amount: 50 },
        { categoryId: 2, amount: 0 },
      ]),
    ).toMatch(/większa od zera/);
  });
});

describe('cleanTags', () => {
  it('trims and drops empty tags and repeats in another letter case', () => {
    expect(cleanTags([' święta ', 'Święta', '', 'do  zwrotu', 'stałe'])).toEqual([
      'święta',
      'do zwrotu',
      'stałe',
    ]);
  });
});

describe('categoryProposer', () => {
  const h = (description: string, categoryId: number, date = '2026-11-01') => ({
    description,
    counterparty: '',
    categoryId,
    date,
  });

  it('takes the category used most often for the same words', () => {
    const history = [h('SUMUP *KAWIARNIA 12', 2), h('SUMUP *KAWIARNIA 77', 2), h('SUMUP *KAWIARNIA 1', 3)];
    expect(categoryProposer(history)({ description: 'SUMUP *KAWIARNIA 99', counterparty: '' })).toBe(2);
  });

  it('settles a tie by the latest use, then falls back to the first word', () => {
    const tie = [h('Teatr Roma bilety', 4, '2026-10-01'), h('Teatr Roma bilety', 5, '2026-11-01')];
    expect(categoryProposer(tie)({ description: 'Teatr Roma bilety', counterparty: '' })).toBe(5);
    expect(categoryProposer(tie)({ description: 'Teatr Nowy', counterparty: '' })).toBe(5);
  });

  it('proposes nothing without history', () => {
    expect(
      categoryProposer([h('Biedronka', 1)])({ description: 'PAYPAL *STEAM', counterparty: '' }),
    ).toBeNull();
  });
});

describe('revealDay', () => {
  it('counts days after the purchase, across a month and a year', () => {
    expect(revealDay('2026-12-17', 14)).toBe('2026-12-31');
    expect(revealDay('2026-12-20', 14)).toBe('2027-01-03');
    expect(revealDay('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('adds whole days over the clock-change days and keeps the day at zero', () => {
    expect(revealDay('2026-03-28', 1)).toBe('2026-03-29');
    expect(revealDay('2026-03-29', 1)).toBe('2026-03-30');
    expect(revealDay('2026-10-24', 2)).toBe('2026-10-26');
    expect(revealDay('2027-01-31', 29)).toBe('2027-03-01');
    expect(revealDay('2026-12-31', 0)).toBe('2026-12-31');
  });

  it('is null when shown only by hand', () => {
    expect(revealDay('2026-12-17', null)).toBeNull();
  });
});

describe('personalLines', () => {
  const people = [
    { id: 2, name: 'Ola' },
    { id: 3, name: 'Jan' },
  ];

  it('has a line for every person, also at zero', () => {
    expect(personalLines(people, [])).toEqual([
      { userId: 2, name: 'Ola', amount: 0 },
      { userId: 3, name: 'Jan', amount: 0 },
    ]);
  });

  it('adds the sums of a person in cents', () => {
    const sums = [
      { userId: 3, amount: 0.1 },
      { userId: 3, amount: 0.2 },
      { userId: 9, amount: 50 },
    ];
    expect(personalLines(people, sums)[1]).toEqual({ userId: 3, name: 'Jan', amount: 0.3 });
  });

  it('adds a hundred grosze and refunds to the exact sum', () => {
    const sums = [
      ...Array.from({ length: 100 }, () => ({ userId: 2, amount: 0.01 })),
      { userId: 2, amount: -0.3 },
    ];
    expect(personalLines(people, sums)[0]).toEqual({ userId: 2, name: 'Ola', amount: 0.7 });
  });
});

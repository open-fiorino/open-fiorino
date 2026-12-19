import { describe, expect, it } from 'vitest';
import {
  addMonths,
  cover,
  distribute,
  guessGroup,
  monthRange,
  movePlan,
  nextMonth,
  overspend,
  propose,
  summarize,
  undoNext,
  unplanned,
} from './engine.js';

describe('months', () => {
  it('moves across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-03', -3)).toBe('2025-12');
  });

  it('knows the last day, also in February of a leap year', () => {
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-11')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });
});

describe('summarize', () => {
  it('adds spending in envelopes and outside them up to the month expenses', () => {
    const { envelopes, totals } = summarize(
      [
        { id: 1, plan: 1000, spent: 400.1 },
        { id: 2, plan: 100, spent: 150.2 },
      ],
      49.7,
    );
    expect(envelopes.map((e) => [e.left, e.over])).toEqual([
      [599.9, false],
      [-50.2, true],
    ]);
    expect(totals).toEqual({
      plan: 1100,
      spent: 550.3,
      left: 549.7,
      unassigned: 49.7,
      personal: 0,
      expenses: 600,
      over: 1,
    });
  });

  it('counts purchases hidden from the member in the month expenses, never in an envelope', () => {
    const { envelopes, totals } = summarize([{ id: 1, plan: 1000, spent: 400 }], 0, 389);
    expect(envelopes[0].left).toBe(600);
    expect(totals).toMatchObject({ spent: 400, personal: 389, expenses: 789 });
  });

  it('an envelope spent exactly to zero is not over', () => {
    expect(summarize([{ id: 1, plan: 0.3, spent: 0.1 + 0.2 }], 0).envelopes[0]).toMatchObject({
      left: 0,
      over: false,
    });
  });
});

describe('movePlan', () => {
  const food = { id: 1, plan: 800, spent: 900 };
  const fun = { id: 2, plan: 300, spent: 100 };

  it('keeps the total plan', () => {
    const r = movePlan(fun, food, 100);
    expect(r).toEqual({ from: 200, to: 900 });
    if ('from' in r) expect(r.from + r.to).toBe(fun.plan + food.plan);
  });

  it('gives at most what is left in the source', () => {
    expect(movePlan(fun, food, 200)).toEqual({ from: 100, to: 1000 });
    expect(movePlan(fun, food, 200.01)).toEqual({ error: 'W tej kopercie zostało tylko 200,00 zł.' });
    expect(movePlan(food, fun, 1)).toEqual({ error: 'W tej kopercie nic nie zostało.' });
  });

  it('refuses nothing and the same envelope', () => {
    expect(movePlan(fun, food, 0)).toHaveProperty('error');
    expect(movePlan(fun, fun, 10)).toHaveProperty('error');
  });
});

describe('propose', () => {
  it('plans the 3-month average rounded up to 10 zł, biggest first', () => {
    const r = propose(
      [
        { categoryId: 1, name: 'Restauracje', spent: 301 },
        { categoryId: 2, name: 'Jedzenie i zakupy', spent: 3000 },
        { categoryId: 3, name: 'Inne', spent: 0 },
      ],
      3,
    );
    expect(r).toEqual([
      { categoryId: 2, name: 'Jedzenie i zakupy', group: 'daily', average: 1000, plan: 1000 },
      { categoryId: 1, name: 'Restauracje', group: 'daily', average: 100.33, plan: 110 },
    ]);
  });

  it('guesses the group from the name', () => {
    expect(guessGroup('Mieszkanie i rachunki')).toBe('fixed');
    expect(guessGroup('Subskrypcje')).toBe('fixed');
    expect(guessGroup('Prezenty')).toBe('seasonal');
    expect(guessGroup('Transport')).toBe('daily');
  });
});

describe('the Buffer', () => {
  it('covers overspends in order and never goes below zero', () => {
    const wanted = [
      { id: 1, amount: 80 },
      { id: 2, amount: 80 },
      { id: 3, amount: 10 },
    ];
    expect(cover(wanted, 100)).toEqual([
      { id: 1, amount: 80 },
      { id: 2, amount: 20 },
    ]);
    expect(cover(wanted, 0)).toEqual([]);
    expect(cover(wanted, -5)).toEqual([]);
  });

  it('takes the overspend of every envelope over plan', () => {
    const { envelopes } = summarize(
      [
        { id: 1, plan: 100, spent: 120.5 },
        { id: 2, plan: 100, spent: 50 },
      ],
      0,
    );
    expect(overspend(envelopes)).toEqual([{ id: 1, amount: 20.5 }]);
  });

  it('moves back exactly what it gave, limited by the plan instead of what is left', () => {
    const buffer = { id: 9, plan: 300, spent: 0 };
    const target = { id: 1, plan: 100, spent: 140 };
    const given = movePlan(buffer, target, 40);
    expect(given).toEqual({ from: 260, to: 140 });
    if ('error' in given) return;
    expect(movePlan({ ...target, plan: given.to }, { ...buffer, plan: given.from }, 40)).toEqual({
      error: 'W tej kopercie nic nie zostało.',
    });
    expect(movePlan({ ...target, plan: given.to }, { ...buffer, plan: given.from }, 40, 'plan')).toEqual({
      from: 100,
      to: 300,
    });
    expect(movePlan({ ...target, plan: 10 }, buffer, 40, 'plan')).toHaveProperty('error');
  });
});

describe('income without an envelope', () => {
  it('is income minus what this month put into the plans, carried money aside', () => {
    expect(
      unplanned(7200, [
        { id: 1, plan: 1000, carried: 0 },
        { id: 2, plan: 500, carried: 200 },
        { id: 9, plan: 300, carried: 300 },
      ]),
    ).toBe(5900);
  });

  it('splits only what is free and keeps the month in balance', () => {
    const plans = [
      { id: 1, plan: 1000, carried: 0 },
      { id: 9, plan: 300, carried: 300 },
    ];
    const free = unplanned(2000, plans);
    const r = distribute(free, [
      { id: 1, amount: 600.5 },
      { id: 9, amount: 100 },
    ]);
    expect(r).toEqual({ total: 700.5, left: 299.5 });
    const after = [
      { id: 1, plan: 1600.5, carried: 0 },
      { id: 9, plan: 400, carried: 300 },
    ];
    expect(unplanned(2000, after)).toBe(299.5);
    expect(distribute(free, [{ id: 1, amount: 1000.01 }])).toEqual({
      error: expect.stringMatching(/^Bez koperty jest tylko 1\s000,00 zł\.$/),
    });
    expect(distribute(0, [{ id: 1, amount: 1 }])).toEqual({ error: 'Wszystkie wpływy są już w kopertach.' });
    expect(distribute(free, [{ id: 1, amount: 0 }])).toHaveProperty('error');
  });
});

describe('the next month', () => {
  const { envelopes } = summarize(
    [
      { id: 1, plan: 1000, spent: 800 },
      { id: 2, plan: 200, spent: 250 },
      { id: 3, plan: 100, spent: 0 },
    ],
    0,
  );
  const next = envelopes.map((e) => ({ ...e, next: e.id === 2 ? 300 : e.plan }));
  const total = (rows: { amount: number }[]) => rows.reduce((s, r) => s + r.amount, 0);

  it('sends what is left to the Buffer, overspends do not carry over', () => {
    const rows = nextMonth(next, { id: 9, left: 150 }, 'buffer');
    expect(rows).toEqual([
      { id: 1, amount: 1000, carried: 0 },
      { id: 2, amount: 300, carried: 0 },
      { id: 3, amount: 100, carried: 0 },
      { id: 9, amount: 450, carried: 450 },
    ]);
    expect(total(rows)).toBe(1400 + 150 + 300);
  });

  it('keeps what is left in the envelopes, and the Buffer carries over whole', () => {
    const rows = nextMonth(next, { id: 9, left: 150 }, 'keep');
    expect(rows).toEqual([
      { id: 1, amount: 1200, carried: 200 },
      { id: 2, amount: 300, carried: 0 },
      { id: 3, amount: 200, carried: 100 },
      { id: 9, amount: 150, carried: 150 },
    ]);
    expect(total(rows)).toBe(total(nextMonth(next, { id: 9, left: 150 }, 'buffer')));
    expect(
      unplanned(
        1400,
        rows.map((r) => ({ ...r, plan: r.amount })),
      ),
    ).toBe(0);
  });
});

describe('undoNext', () => {
  const changes = [
    { id: 1, before: { amount: 500, carried: 0 }, after: { amount: 620.5, carried: 120.5 } },
    { id: 9, before: null, after: { amount: 300, carried: 300 } },
  ];

  it('puts back the rows as they were, and removes the ones that were not there', () => {
    const now = new Map([
      [1, { amount: 620.5, carried: 120.5 }],
      [9, { amount: 300, carried: 300 }],
    ]);
    expect(undoNext(changes, now)).toEqual({
      restore: [
        { id: 1, row: { amount: 500, carried: 0 } },
        { id: 9, row: null },
      ],
    });
  });

  it('puts nothing back when someone changed a plan or the carried part since then', () => {
    const now = new Map([
      [1, { amount: 700, carried: 120.5 }],
      [9, { amount: 300, carried: 0 }],
    ]);
    expect(undoNext(changes, now)).toEqual({ changed: [1, 9] });
  });

  it('treats a removed row as a change', () => {
    expect(undoNext(changes, new Map([[1, { amount: 620.5, carried: 120.5 }]]))).toEqual({ changed: [9] });
  });
});

describe('edge cases', () => {
  it('moves months by more than a year both ways', () => {
    expect(addMonths('2028-02', 12)).toBe('2029-02');
    expect(addMonths('2026-01', -13)).toBe('2024-12');
    expect(addMonths('2026-12', 0)).toBe('2026-12');
  });

  it('sums nothing to zero and many small amounts in grosze', () => {
    expect(summarize([], 0).totals).toEqual({
      plan: 0,
      spent: 0,
      left: 0,
      unassigned: 0,
      personal: 0,
      expenses: 0,
      over: 0,
    });
    const tiny = [...Array(100)].map((_, i) => ({ id: i, plan: 0.1, spent: 0.07 }));
    expect(summarize(tiny, 0.1 + 0.2).totals).toMatchObject({ plan: 10, spent: 7, left: 3, expenses: 7.3 });
  });

  it('counts a refund as more left, not as over', () => {
    expect(summarize([{ id: 1, plan: 100, spent: -20 }], 0).envelopes[0]).toMatchObject({
      left: 120,
      over: false,
    });
  });

  it('moves exactly what is left to the grosz', () => {
    expect(movePlan({ id: 1, plan: 0.3, spent: 0.1 }, { id: 2, plan: 0, spent: 0 }, 0.2)).toEqual({
      from: 0.1,
      to: 0.2,
    });
    expect(movePlan({ id: 1, plan: 10, spent: 0 }, { id: 2, plan: 0, spent: 0 }, -1)).toHaveProperty('error');
    expect(movePlan({ id: 1, plan: 10, spent: 0 }, { id: 2, plan: 0, spent: 0 }, 0.004)).toHaveProperty(
      'error',
    );
  });

  it('skips nothing wanted and refuses a negative split', () => {
    expect(
      cover(
        [
          { id: 1, amount: 0 },
          { id: 2, amount: -3 },
          { id: 3, amount: 0.1 },
        ],
        0.1,
      ),
    ).toEqual([{ id: 3, amount: 0.1 }]);
    expect(
      distribute(100, [
        { id: 1, amount: 50 },
        { id: 2, amount: -10 },
      ]),
    ).toEqual({ error: 'Kwota nie może być ujemna.' });
    expect(
      distribute(0.3, [
        { id: 1, amount: 0.1 },
        { id: 2, amount: 0.2 },
      ]),
    ).toEqual({ total: 0.3, left: 0 });
    expect(unplanned(0, [])).toBe(0);
  });

  it('keeps what is left in the envelopes without a Buffer', () => {
    const { envelopes } = summarize(
      [
        { id: 1, plan: 100, spent: 60 },
        { id: 2, plan: 50, spent: 80 },
      ],
      0,
    );
    const next = envelopes.map((e) => ({ ...e, next: e.plan }));
    const rows = [
      { id: 1, amount: 140, carried: 40 },
      { id: 2, amount: 50, carried: 0 },
    ];
    expect(nextMonth(next, null, 'buffer')).toEqual(rows);
    expect(nextMonth(next, null, 'keep')).toEqual(rows);
    expect(nextMonth([], { id: 9, left: -20 }, 'buffer')).toEqual([{ id: 9, amount: 0, carried: 0 }]);
  });

  it('orders proposals of the same average by name and rounds a half grosz', () => {
    expect(
      propose(
        [
          { categoryId: 1, name: 'Zdrowie', spent: 30 },
          { categoryId: 2, name: 'Apteka', spent: 30 },
          { categoryId: 3, name: 'Zwroty', spent: -10 },
        ],
        3,
      ).map((p) => [p.name, p.average, p.plan]),
    ).toEqual([
      ['Apteka', 10, 10],
      ['Zdrowie', 10, 10],
    ]);
    expect(propose([{ categoryId: 1, name: 'Ferie', spent: 0.05 }], 2)).toEqual([
      { categoryId: 1, name: 'Ferie', group: 'seasonal', average: 0.03, plan: 10 },
    ]);
  });
});

describe('limits to the grosz', () => {
  const full = { id: 1, plan: 100, spent: 99.99 };
  const other = { id: 2, plan: 0, spent: 0 };

  it('moves a single grosz and the whole plan, but not a grosz more', () => {
    expect(movePlan(full, other, 0.01)).toEqual({ from: 99.99, to: 0.01 });
    expect(movePlan(full, other, 0.02)).toEqual({ error: 'W tej kopercie zostało tylko 0,01 zł.' });
    expect(movePlan(full, other, 100, 'plan')).toEqual({ from: 0, to: 100 });
    expect(movePlan(full, other, 100.01, 'plan')).toHaveProperty('error');
    expect(movePlan({ id: 1, plan: 1, spent: 0.99 }, other, 0.02)).toEqual({
      error: 'W tej kopercie zostało tylko 0,01 zł.',
    });
  });

  it('lets the Buffer give its last grosz', () => {
    expect(cover([{ id: 1, amount: 0.01 }], 0.01)).toEqual([{ id: 1, amount: 0.01 }]);
  });

  it('splits income with a zero beside a real amount, down to one grosz free', () => {
    expect(
      distribute(0.02, [
        { id: 1, amount: 0 },
        { id: 2, amount: 0.01 },
      ]),
    ).toEqual({ total: 0.01, left: 0.01 });
    expect(distribute(1, [{ id: 1, amount: -0.01 }])).toEqual({ error: 'Kwota nie może być ujemna.' });
    expect(distribute(0.01, [{ id: 1, amount: 0.02 }])).toEqual({ error: 'Bez koperty jest tylko 0,01 zł.' });
  });
});

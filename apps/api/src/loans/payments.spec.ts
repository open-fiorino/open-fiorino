import { describe, expect, it } from 'vitest';
import type { Installment } from './engine.js';
import { dueDate, fits, match, stateOf, thisMonth } from './payments.js';

const row = (date: string, payment = 2650): Installment => ({
  n: 1,
  date,
  rate: 7,
  payment,
  interest: 2000,
  principal: payment - 2000,
  overpayment: 0,
  balance: 100_000,
});

describe('dueDate', () => {
  it('moves the installment to the day of collection in its month', () => {
    expect(dueDate('2026-12-01', 15)).toBe('2026-12-15');
    expect(dueDate('2026-02-01', 31)).toBe('2026-02-28');
    expect(dueDate('2026-12-10', null)).toBe('2026-12-10');
  });
});

describe('fits', () => {
  it('takes a debit within 2% and 5 days', () => {
    expect(fits({ id: 1, date: '2026-12-20', amount: -2650 * 1.02 }, 2650, '2026-12-15')).toBe(true);
    expect(fits({ id: 1, date: '2026-12-10', amount: -2650 * 0.98 }, 2650, '2026-12-15')).toBe(true);
  });
  it('skips a debit too far in amount or day, and money in', () => {
    expect(fits({ id: 1, date: '2026-12-15', amount: -2650 * 1.03 }, 2650, '2026-12-15')).toBe(false);
    expect(fits({ id: 1, date: '2026-12-21', amount: -2650 }, 2650, '2026-12-15')).toBe(false);
    expect(fits({ id: 1, date: '2026-12-15', amount: 2650 }, 2650, '2026-12-15')).toBe(false);
  });
});

describe('match', () => {
  const rows = [row('2026-11-01'), row('2026-12-01')];

  it('picks the closest debit by day, then by amount, each once', () => {
    const paid = match(
      rows,
      15,
      [
        { id: 1, date: '2026-11-17', amount: -2650 },
        { id: 2, date: '2026-11-15', amount: -2660 },
        { id: 3, date: '2026-11-15', amount: -2650 },
        { id: 4, date: '2026-12-14', amount: -2650 },
      ],
      [],
    );
    expect(paid.map((p) => p.txId)).toEqual([3, 4]);
    expect(paid[1].due).toBe('2026-12-15');
  });

  it('finds a debit up to 5 days away on both sides, not further', () => {
    for (const [date, id] of [
      ['2026-12-10', 1],
      ['2026-12-20', 1],
      ['2026-12-09', null],
      ['2026-12-21', null],
    ] as const)
      expect(match([row('2026-12-15')], null, [{ id: 1, date, amount: -2650 }], [])[0]!.txId, date).toBe(id);
  });

  it('takes the older debit when day and amount are equally close', () => {
    const debits = [
      { id: 9, date: '2026-11-14', amount: -2660 },
      { id: 5, date: '2026-11-16', amount: -2640 },
    ];
    expect(match([row('2026-11-01')], 15, debits, [])[0].txId).toBe(5);
    expect(match([row('2026-11-01')], 15, [...debits].reverse(), [])[0].txId).toBe(5);
  });

  it('lets a person pin another debit or none', () => {
    const debits = [
      { id: 1, date: '2026-11-15', amount: -2650 },
      { id: 2, date: '2026-12-15', amount: -2650 },
    ];
    const paid = match(rows, 15, debits, [
      { month: '2026-11-01', txId: null },
      { month: '2026-12-01', txId: 9 },
    ]);
    expect(paid.map((p) => [p.txId, p.pinned])).toEqual([
      [null, true],
      [9, true],
    ]);
  });

  it('takes a debit 1.5% off and a pinned one far outside the tolerance', () => {
    const paid = match(
      rows,
      15,
      [
        { id: 1, date: '2026-11-15', amount: -2650 * 1.015 },
        { id: 2, date: '2026-12-15', amount: -12 },
      ],
      [{ month: '2026-12-01', txId: 2 }],
    );
    expect(paid.map((p) => [p.txId, p.pinned])).toEqual([
      [1, false],
      [2, true],
    ]);
  });

  it('does not reuse a pinned debit for another month', () => {
    const paid = match(
      [row('2026-11-01'), row('2026-11-03')],
      null,
      [{ id: 1, date: '2026-11-02', amount: -2650 }],
      [{ month: '2026-12-01', txId: 1 }],
    );
    expect(paid.map((p) => p.txId)).toEqual([null, null]);
  });
});

describe('stateOf', () => {
  const [p] = match([row('2026-12-01')], 15, [], []);
  it('waits until 5 days after the day of collection, then is late', () => {
    expect(stateOf(p, '2026-12-10')).toBe('waiting');
    expect(stateOf(p, '2026-12-20')).toBe('waiting');
    expect(stateOf(p, '2026-12-21')).toBe('late');
  });
  it('is paid with a debit', () => {
    expect(stateOf({ ...p, txId: 1 }, '2026-12-01')).toBe('paid');
  });
  it('finds the installment of this month', () => {
    expect(thisMonth([p], '2026-12-31')).toBe(p);
    expect(thisMonth([p], '2027-01-01')).toBeNull();
  });
});

describe('match with the list of the bank', () => {
  const bank = { date: '2026-11-03', payment: 2700.5, principal: 700, balance: 99_300 };
  const debit = (id: number, date: string, amount = -2700.5) => ({ id, date, amount });
  const one = (...debits: ReturnType<typeof debit>[]) =>
    match([row('2026-11-01')], null, debits, [], [bank])[0]!;

  it('takes the one debit of the same amount and shows how the bank split it', () => {
    const paid = one(debit(1, '2026-11-03'), debit(2, '2026-11-03', -2690));
    expect(paid.txId).toBe(1);
    expect(paid.row).toMatchObject({ payment: 2700.5, principal: 700, interest: 2000.5, balance: 99_300 });
  });
  it('asks when several fit or only a similar one does', () => {
    expect(one(debit(1, '2026-11-03'), debit(2, '2026-11-04'))).toMatchObject({ txId: null, maybe: [1, 2] });
    expect(one(debit(3, '2026-11-05', -2690))).toMatchObject({ txId: null, maybe: [3] });
    expect(one(debit(3, '2026-11-20'))).toMatchObject({ txId: null, maybe: [] });
  });
  it('leaves installments the list does not have to the usual rules', () => {
    const [, second] = match(
      [row('2026-11-01'), row('2026-12-01')],
      null,
      [debit(1, '2026-12-02', -2650)],
      [],
      [{ ...bank, principal: null }],
    );
    expect(second!.txId).toBe(1);
  });
});

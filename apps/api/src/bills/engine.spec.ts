import { describe, expect, it } from 'vitest';
import { addDays } from '../common/dates.js';
import {
  assign,
  type Bill,
  billState,
  claims,
  cycleOf,
  detect,
  monthly,
  priceOf,
  shortfalls,
  type Tx,
  yearly,
} from './engine.js';

let id = 0;
const tx = (
  date: string,
  amount: number,
  key = 'netflix',
  accountId = 1,
  categoryId: number | null = 7,
): Tx => ({
  id: ++id,
  accountId,
  date,
  amount,
  text: `${key} com platnosc karta`,
  key,
  label: key.toUpperCase(),
  categoryId,
});

const DAY = '2026-12-22';

describe('cycles and sums', () => {
  it('names the cycle from the gap in days', () => {
    expect(cycleOf(28)).toBe('monthly');
    expect(cycleOf(35)).toBe('monthly');
    expect(cycleOf(61)).toBe('bimonthly');
    expect(cycleOf(92)).toBe('quarterly');
    expect(cycleOf(365)).toBe('yearly');
    expect(cycleOf(45)).toBeNull();
    expect(cycleOf(7)).toBeNull();
  });

  it('averages per month and sums per year', () => {
    expect(monthly(49.99, 'monthly')).toBe(49.99);
    expect(monthly(362, 'bimonthly')).toBe(181);
    expect(monthly(300, 'quarterly')).toBe(100);
    expect(monthly(1200, 'yearly')).toBe(100);
    expect(monthly(100, 'yearly')).toBe(8.33);
    expect(yearly(49.99, 'monthly')).toBe(599.88);
    expect(yearly(362, 'bimonthly')).toBe(2172);
    expect(yearly(300, 'quarterly')).toBe(1200);
  });
});

describe('price', () => {
  it('keeps a steady price', () => {
    expect(priceOf([39.99, 39.99, 39.99])).toEqual({ amount: 39.99, estimated: false, previous: null });
  });
  it('sees a new price after a steady one', () => {
    expect(priceOf([39.99, 39.99, 49.99])).toEqual({ amount: 49.99, estimated: false, previous: 39.99 });
    expect(priceOf([39.99, 49.99, 49.99])?.previous).toBeNull();
  });
  it('estimates varying amounts from the last three', () => {
    expect(priceOf([300, 340, 362, 355])).toEqual({ amount: 352.33, estimated: true, previous: null });
  });
});

describe('detect', () => {
  it('needs three similar charges', () => {
    expect(detect([tx('2026-10-12', -60), tx('2026-11-12', -60)], [])).toEqual([]);
    const [s] = detect([tx('2026-09-12', -60), tx('2026-10-12', -60), tx('2026-11-12', -60)], []);
    expect(s).toMatchObject({
      kind: 'payment',
      cycle: 'monthly',
      amount: 60,
      pattern: 'netflix',
      name: 'NETFLIX',
      categoryId: 7,
      next: '2026-12-12',
    });
    expect(s.charges).toHaveLength(3);
  });

  it('accepts different amounts and estimates the next one', () => {
    const [s] = detect(
      [tx('2026-06-10', -340, 'tauron'), tx('2026-08-10', -362, 'tauron'), tx('2026-10-10', -355, 'tauron')],
      [],
    );
    expect(s).toMatchObject({ cycle: 'bimonthly', estimated: true, amount: 352.33, next: '2026-12-10' });
  });

  it('accepts days moved by a weekend', () => {
    const [s] = detect(
      [
        tx('2026-08-10', -149, 'silownia'),
        tx('2026-09-14', -149, 'silownia'),
        tx('2026-10-09', -149, 'silownia'),
        tx('2026-11-12', -149, 'silownia'),
      ],
      [],
    );
    expect(s).toMatchObject({ cycle: 'monthly', amount: 149, last: '2026-11-12', next: '2026-12-12' });
    expect(s.charges).toHaveLength(4);
  });

  it('keeps two subscriptions of one company apart', () => {
    const found = detect(
      [
        tx('2026-09-03', -4.99, 'apple com'),
        tx('2026-09-20', -39.99, 'apple com'),
        tx('2026-10-03', -4.99, 'apple com'),
        tx('2026-10-20', -39.99, 'apple com'),
        tx('2026-11-03', -4.99, 'apple com'),
        tx('2026-11-20', -49.99, 'apple com'),
      ],
      [],
    );
    expect(found.map((s) => [s.amount, s.previous, s.next])).toEqual([
      [4.99, null, '2026-12-03'],
      [49.99, 39.99, '2026-12-20'],
    ]);
  });

  it('keeps two subscriptions of the same price apart by their days', () => {
    const days = ['09', '10', '11'].flatMap((m) => [`2026-${m}-03`, `2026-${m}-20`]);
    const found = detect(
      days.map((d) => tx(d, -29.99, 'spotify')),
      [],
    );
    expect(found.map((s) => s.next)).toEqual(['2026-12-03', '2026-12-20']);
  });

  it('drops a payment that has ended, once the statement goes past it', () => {
    const old = [tx('2026-06-05', -85, 'kurs'), tx('2026-07-05', -85, 'kurs'), tx('2026-08-05', -85, 'kurs')];
    expect(detect(old, [])).toHaveLength(1);
    expect(detect([...old, tx('2026-09-14', -20, 'zabka')], [])).toHaveLength(1);
    expect(detect([...old, tx('2026-09-16', -20, 'zabka')], [])).toEqual([]);
  });

  it('ignores everyday shopping at one shop', () => {
    const shop: Tx[] = [];
    for (let d = '2026-09-01'; d < '2026-12-01'; d = addDays(d, 4)) shop.push(tx(d, -100, 'biedronka'));
    expect(detect(shop, [])).toEqual([]);
  });

  it('finds a regular income', () => {
    const pay = ['2026-09-10', '2026-10-09', '2026-11-10'].map((d) => tx(d, 12900, 'firma przyklad'));
    expect(detect(pay, [])[0]).toMatchObject({ kind: 'income', amount: 12900, cycle: 'monthly' });
  });

  it('leaves out loan installments, which the loan already shows', () => {
    const rata = ['2026-09-15', '2026-10-15', '2026-11-16'].map((d) => tx(d, -2650, 'rata kredytu'));
    const loan = ['2026-09-15', '2026-10-15', '2026-11-15'].map((date) => ({
      loanId: 1,
      date,
      payment: 2650.4,
    }));
    expect(detect(rata, [])).toHaveLength(1);
    expect(detect(rata, loan)).toEqual([]);
  });
});

const bill = (b: Partial<Bill> = {}): Bill => ({
  id: 1,
  accountId: 1,
  kind: 'payment',
  pattern: 'netflix',
  amount: 60,
  cycle: 'monthly',
  anchor: '2026-11-12',
  ...b,
});

describe('bills', () => {
  it('claims charges by account, words, direction and amount', () => {
    expect(claims(bill(), tx('2026-12-12', -60))).toBe(true);
    expect(claims(bill(), tx('2026-12-12', -75))).toBe(true);
    expect(claims(bill(), tx('2026-12-12', -120))).toBe(false);
    expect(claims(bill(), tx('2026-12-12', 60))).toBe(false);
    expect(claims(bill(), tx('2026-12-12', -60, 'spotify'))).toBe(false);
    expect(claims(bill(), tx('2026-12-12', -60, 'netflix', 2))).toBe(false);
    expect(claims(bill({ accountId: null }), tx('2026-12-12', -60, 'netflix', 2))).toBe(true);
  });

  it('gives each charge to one bill', () => {
    const a = bill({ id: 1, amount: 29.99, anchor: '2026-11-03', pattern: 'spotify' });
    const b = bill({ id: 2, amount: 29.99, anchor: '2026-11-20', pattern: 'spotify' });
    const t1 = tx('2026-12-04', -29.99, 'spotify');
    const t2 = tx('2026-12-19', -29.99, 'spotify');
    const m = assign([a, b], [t1, t2]);
    expect(m.get(1)!.map((t) => t.id)).toEqual([t1.id]);
    expect(m.get(2)!.map((t) => t.id)).toEqual([t2.id]);
  });

  it('lists due dates in the next 30 days', () => {
    const s = billState(bill(), [], DAY, addDays(DAY, 30), null);
    expect(s.due).toEqual(['2027-01-12']);
    expect(s.next).toBe('2027-01-12');
    expect(s.amount).toBe(60);
  });

  it('drops a due date paid by a transaction, early or late', () => {
    const paidEarly = billState(
      bill({ anchor: '2026-12-24' }),
      [tx('2026-12-21', -60)],
      DAY,
      addDays(DAY, 30),
      DAY,
    );
    expect(paidEarly.due).toEqual(['2027-01-21']);
    expect(paidEarly.lastCharge).toBe('2026-12-21');
    expect(paidEarly.missed).toBeNull();
  });

  it('follows a new price from the transactions', () => {
    const s = billState(
      bill({ amount: 39.99 }),
      [tx('2026-10-12', -39.99), tx('2026-11-12', -39.99), tx('2026-12-12', -49.99)],
      DAY,
      addDays(DAY, 30),
      DAY,
    );
    expect(s).toMatchObject({ amount: 49.99, previous: 39.99, due: ['2027-01-12'] });
  });

  it('says when a statement shows no charge on a due date', () => {
    const s = billState(bill({ anchor: '2026-10-12' }), [tx('2026-10-12', -60)], DAY, addDays(DAY, 30), DAY);
    expect(s.missed).toBe('2026-11-12');
    expect(
      billState(bill({ anchor: '2026-10-12' }), [tx('2026-10-12', -60)], DAY, addDays(DAY, 30), '2026-11-15')
        .missed,
    ).toBeNull();
  });

  it('keeps the day of month of a bill added by hand', () => {
    const s = billState(
      bill({ anchor: '2027-01-31', cycle: 'monthly' }),
      [],
      '2027-01-20',
      '2027-03-31',
      null,
    );
    expect(s.due).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });

  it('puts a yearly bill beyond 30 days as next', () => {
    const s = billState(bill({ anchor: '2026-03-01', cycle: 'yearly' }), [], DAY, addDays(DAY, 30), null);
    expect(s).toMatchObject({ due: [], next: '2027-03-01' });
  });
});

describe('shortfalls', () => {
  it('warns when the payments of a month exceed what is left in an envelope', () => {
    const planned = [
      { date: '2026-12-27', envelopeId: 1, amount: 49.99 },
      { date: '2026-12-29', envelopeId: 1, amount: 10 },
      { date: '2027-01-03', envelopeId: 1, amount: 85 },
      { date: '2026-12-28', envelopeId: 2, amount: 20 },
    ];
    expect(
      shortfalls(planned, [
        { id: 1, name: 'Subskrypcje', month: '2026-12', left: 35.04 },
        { id: 2, name: 'Zdrowie', month: '2026-12', left: 100 },
      ]),
    ).toEqual([{ envelopeId: 1, name: 'Subskrypcje', date: '2026-12-27', short: 24.95 }]);
  });
});

import { describe, expect, it } from 'vitest';
import { addDays, daysBetween } from '../common/dates.js';
import {
  AMOUNT_TOLERANCE,
  assign,
  type Bill,
  billState,
  chains,
  claims,
  cycleOf,
  detect,
  forecast,
  ended,
  everyday,
  monthly,
  nearestDue,
  occurrences,
  priceOf,
  type Tx,
  yearly,
} from './engine.js';

let id = 0;
const none = new Set<number>();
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
    expect(detect([tx('2026-10-12', -60), tx('2026-11-12', -60)], none)).toEqual([]);
    const [s] = detect([tx('2026-09-12', -60), tx('2026-10-12', -60), tx('2026-11-12', -60)], none);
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
      none,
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
      none,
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
      none,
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
      none,
    );
    expect(found.map((s) => s.next)).toEqual(['2026-12-03', '2026-12-20']);
  });

  it('drops a payment that has ended, once the statement goes past it', () => {
    const old = [tx('2026-06-05', -85, 'kurs'), tx('2026-07-05', -85, 'kurs'), tx('2026-08-05', -85, 'kurs')];
    expect(detect(old, none)).toHaveLength(1);
    expect(detect([...old, tx('2026-09-14', -20, 'zabka')], none)).toHaveLength(1);
    expect(detect([...old, tx('2026-09-16', -20, 'zabka')], none)).toEqual([]);
  });

  it('ignores everyday shopping at one shop', () => {
    const shop: Tx[] = [];
    for (let d = '2026-09-01'; d < '2026-12-01'; d = addDays(d, 4)) shop.push(tx(d, -100, 'biedronka'));
    expect(detect(shop, none)).toEqual([]);
  });

  it('finds a regular income', () => {
    const pay = ['2026-09-10', '2026-10-09', '2026-11-10'].map((d) => tx(d, 12900, 'firma przyklad'));
    expect(detect(pay, none)[0]).toMatchObject({ kind: 'income', amount: 12900, cycle: 'monthly' });
  });

  it('leaves out the transactions that paid a loan installment', () => {
    const rata = ['2026-09-15', '2026-10-15', '2026-11-16'].map((d) => tx(d, -2650, 'rata kredytu'));
    expect(detect(rata, none)).toHaveLength(1);
    expect(detect(rata, new Set(rata.map((t) => t.id)))).toEqual([]);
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

describe('a payment that changes', () => {
  const power: Bill = {
    id: 1,
    accountId: 1,
    kind: 'payment',
    pattern: 'tauron',
    amount: 240,
    cycle: 'monthly',
    anchor: '2026-10-08',
    varies: true,
  };
  it('is told by its words and day, whatever the amount', () => {
    expect(claims(power, tx('2026-12-09', -520, 'tauron'))).toBe(true);
    expect(claims(power, tx('2026-12-15', -240, 'tauron'))).toBe(true);
    expect(claims(power, tx('2026-12-16', -240, 'tauron'))).toBe(false);
    expect(claims({ ...power, varies: false }, tx('2026-12-09', -520, 'tauron'))).toBe(false);
  });
  it('leaves a charge that fits a steady payment to that one', () => {
    const steady: Bill = { ...power, id: 2, amount: 50, varies: false };
    const [small, big] = [tx('2026-12-08', -50, 'tauron'), tx('2026-12-08', -300, 'tauron')];
    const got = assign([power, steady], [small, big]);
    expect(got.get(2)).toEqual([small]);
    expect(got.get(1)).toEqual([big]);
    expect(assign([steady, power], [small, big])).toEqual(got);
  });
  it('sets aside the usual amount again, not the last real one', () => {
    const s = billState(power, [tx('2026-12-08', -900, 'tauron')], DAY, '2027-01-31', null);
    expect(s).toMatchObject({ amount: 240, estimated: true });
  });
  it('knows its nearest due date on both sides of a month and in a short one', () => {
    expect(nearestDue(power, '2026-12-30')).toBe('2027-01-08');
    expect(nearestDue(power, '2025-01-01')).toBe('2025-01-08');
    const last = { ...power, anchor: '2026-01-31' };
    expect(nearestDue(last, '2026-03-02')).toBe('2026-02-28');
    expect(nearestDue({ ...power, cycle: 'yearly' }, '2027-03-01')).toBe('2026-10-08');
  });
});

describe('occurrences', () => {
  const rent: Bill = {
    id: 1,
    accountId: 1,
    kind: 'payment',
    pattern: 'czynsz',
    amount: 890,
    cycle: 'monthly',
    anchor: '2026-11-10',
  };
  const days = (from: string, to: string, charges: Tx[], end: string | null = null) =>
    occurrences(rent, charges, from, to, end).map((o) => [o.date, o.charge?.id ?? null]);

  it('is a charge on its own day, or a due date nobody charged', () => {
    const paid = tx('2026-12-11', -890, 'czynsz');
    expect(days('2026-12-01', '2027-01-31', [paid])).toEqual([
      ['2026-12-11', paid.id],
      ['2027-01-10', null],
    ]);
  });
  it('counts a charge from before a month there, and does not wait for it again', () => {
    const early = tx('2026-11-30', -890, 'czynsz');
    const bill = { ...rent, anchor: '2026-12-01' };
    expect(occurrences(bill, [early], '2026-12-01', '2026-12-31', null)).toEqual([]);
    expect(occurrences(bill, [early], '2026-11-01', '2026-11-30', null)).toHaveLength(1);
  });
  it('is none before the first due date, in a month without one, and where the statement goes past it', () => {
    expect(days('2026-10-01', '2026-10-31', [])).toEqual([]);
    expect(occurrences({ ...rent, cycle: 'quarterly' }, [], '2026-12-01', '2027-01-31', null)).toEqual([]);
    expect(days('2026-12-01', '2026-12-31', [], '2026-12-17')).toEqual([]);
    expect(days('2026-12-01', '2026-12-31', [], '2026-12-16')).toEqual([['2026-12-10', null]]);
  });
});

describe('edge cases', () => {
  it('has no price without charges and rounds a half grosz up', () => {
    expect(priceOf([])).toBeNull();
    expect(priceOf([100, 120.01])).toEqual({ amount: 110.01, estimated: true, previous: null });
    expect(priceOf([100, 120, 130.01])).toEqual({ amount: 116.67, estimated: true, previous: null });
  });

  it('rounds monthly averages to the grosz and sums small amounts exactly', () => {
    expect(monthly(0.05, 'bimonthly')).toBe(0.03);
    expect(monthly(0.01, 'yearly')).toBe(0);
    expect(monthly(0, 'monthly')).toBe(0);
    expect(yearly(0.1, 'monthly')).toBe(1.2);
    expect(yearly(0.07, 'quarterly')).toBe(0.28);
  });

  it('ends a series a third of its cycle after the missing charge', () => {
    expect(ended('2026-11-12', 'monthly', '2026-12-22')).toBe(false);
    expect(ended('2026-11-12', 'monthly', '2026-12-23')).toBe(true);
    expect(ended('2026-03-01', 'yearly', '2027-06-29')).toBe(false);
    expect(ended('2026-03-01', 'yearly', '2027-06-30')).toBe(true);
  });

  it('finds nothing in no transactions and skips zero amounts and charges without words', () => {
    expect(detect([], none)).toEqual([]);
    expect(
      detect(
        ['2026-09-12', '2026-10-12', '2026-11-12'].map((d) => tx(d, 0)),
        none,
      ),
    ).toEqual([]);
    expect(
      detect(
        ['2026-09-12', '2026-10-12', '2026-11-12'].map((d) => tx(d, -60, '')),
        none,
      ),
    ).toEqual([]);
  });

  it('keeps the series across the year end and the end of February', () => {
    const [a] = detect(
      ['2026-11-30', '2026-12-31', '2027-01-31'].map((d) => tx(d, -30, 'czynsz')),
      none,
    );
    expect(a).toMatchObject({ cycle: 'monthly', last: '2027-01-31', next: '2027-02-28' });
    const [b] = detect(
      ['2027-11-30', '2027-12-31', '2028-01-31'].map((d) => tx(d, -30, 'czynsz')),
      none,
    );
    expect(b.next).toBe('2028-02-29');
  });

  it('counts whole days across the clock changes in Warsaw', () => {
    const [spring] = detect(
      ['2026-02-27', '2026-03-29', '2026-04-28'].map((d) => tx(d, -15, 'kino')),
      none,
    );
    expect(spring).toMatchObject({ cycle: 'monthly', next: '2026-05-28' });
    const [autumn] = detect(
      ['2026-09-25', '2026-10-25', '2026-11-25'].map((d) => tx(d, -15, 'kino')),
      none,
    );
    expect(autumn).toMatchObject({ cycle: 'monthly', next: '2026-12-25' });
    expect(cycleOf(24)).toBe('monthly');
    expect(cycleOf(23)).toBeNull();
    expect(cycleOf(38)).toBe('monthly');
    expect(cycleOf(39)).toBeNull();
  });

  it('reads transactions in any order and a second charge on the same day', () => {
    const txs = [tx('2026-11-12', -60), tx('2026-10-12', -60), tx('2026-10-12', -58), tx('2026-09-12', -60)];
    const [s] = detect(txs, none);
    expect(s.charges.map((c) => c.date)).toEqual(['2026-09-12', '2026-10-12', '2026-11-12']);
    expect(s.charges.map((c) => c.id)).toEqual([txs[3].id, txs[1].id, txs[0].id]);
  });

  it('gives a charge to the series of the closest amount', () => {
    const txs = ['09', '10', '11'].flatMap((m) => [
      tx(`2026-${m}-01`, -100, 'bank'),
      tx(`2026-${m}-10`, -110, 'bank'),
    ]);
    expect(detect(txs, none).map((s) => [s.amount, s.next])).toEqual([
      [100, '2026-12-01'],
      [110, '2026-12-10'],
    ]);
  });

  it('names a series by its key without a label and orders the same day by name', () => {
    const series = (key: string, label: string) =>
      ['2026-09-12', '2026-10-12', '2026-11-12'].map((d) => ({ ...tx(d, -20, key), label }));
    const found = detect([...series('zeta', '  '), ...series('alfa', 'Alfa Sp')], none);
    expect(found.map((s) => s.name)).toEqual(['Alfa Sp', 'zeta']);
  });

  it('leaves a charge no bill claims and orders charges of one day', () => {
    const a = bill({ id: 1, pattern: 'netflix' });
    const b = bill({ id: 2, pattern: 'spotify', amount: 20 });
    const t1 = tx('2026-12-12', -60, 'netflix');
    const t2 = tx('2026-12-12', -20, 'spotify');
    const t3 = tx('2026-12-12', -60, 'hbo');
    const m = assign([a, b], [t2, t3, t1]);
    expect(m.get(1)!.map((t) => t.id)).toEqual([t1.id]);
    expect(m.get(2)!.map((t) => t.id)).toEqual([t2.id]);
    expect(assign([], [t1]).size).toBe(0);
  });

  it('puts the next due date of a paid bill after the window', () => {
    const s = billState(
      bill({ anchor: '2026-03-01', cycle: 'yearly' }),
      [tx('2026-03-02', -60)],
      DAY,
      addDays(DAY, 30),
      DAY,
    );
    expect(s).toMatchObject({ due: [], next: '2027-03-02', lastCharge: '2026-03-02', missed: null });
  });

  it('keeps the end of February in a leap year for a bill added by hand', () => {
    const s = billState(bill({ anchor: '2028-01-31' }), [], '2028-01-30', '2028-03-31', null);
    expect(s.due).toEqual(['2028-01-31', '2028-02-29', '2028-03-31']);
  });
});

describe('forecast', () => {
  it('takes payments and everyday spending off the balance day by day', () => {
    const days = forecast(100, 0.1, '2026-02-28', 3, [
      { date: '2026-03-01', amount: -50.5 },
      { date: '2026-03-01', amount: 200 },
      { date: '2026-04-01', amount: 999 },
    ]);
    expect(days).toEqual([
      { date: '2026-02-27', planned: 100, likely: 100 },
      { date: '2026-02-28', planned: 100, likely: 99.9 },
      { date: '2026-03-01', planned: 249.5, likely: 249.3 },
      { date: '2026-03-02', planned: 249.5, likely: 249.2 },
    ]);
  });
});

describe('a shop visited often', () => {
  /** Every charge against every series, as it is said: similar, 20 days on, the closest amount, the oldest series. */
  function plainly(txs: Tx[]): Tx[][] {
    const cents = (x: number) => Math.abs(Math.round(x * 100));
    const similar = (a: number, b: number) =>
      Math.abs(cents(a) - cents(b)) <= Math.max(1, AMOUNT_TOLERANCE * Math.max(cents(a), cents(b)));
    const out: Tx[][] = [];
    for (const t of txs) {
      const far = (c: Tx[]) => Math.abs(c.at(-1)!.amount - t.amount);
      const fits = out.filter(
        (c) => daysBetween(c.at(-1)!.date, t.date) >= 20 && similar(c.at(-1)!.amount, t.amount),
      );
      const best = fits.toSorted((a, b) => far(a) - far(b) || out.indexOf(a) - out.indexOf(b))[0];
      if (best) best.push(t);
      else out.push([t]);
    }
    return out;
  }

  it('is split into the same series as by comparing everything with everything', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (const [days, amounts] of [
      [1, 5],
      [3, 40],
      [9, 3000],
    ] as const) {
      const txs = Array.from({ length: 500 }, (_, i) =>
        tx(addDays('2020-01-01', Math.floor((i * days) / 2)), -(100 + random(amounts) * 7) / 4),
      );
      expect(chains(txs)).toEqual(plainly(txs));
    }
  });

  it('is searched in under a second also after 20,000 charges', () => {
    const txs = Array.from({ length: 20_000 }, (_, i) =>
      tx(addDays('2000-01-01', Math.floor(i / 3)), -(((i * 7919) % 40_000) + 100) / 100),
    );
    const started = performance.now();
    detect(txs, none);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('everyday shopping', () => {
  const of = (words: string, amount = -50, category: string | null = null) =>
    everyday({ ...tx('2026-12-01', amount), text: words }, category);
  it('is no proposal, though the visits repeat; contracts and pay are', () => {
    expect(
      ['mcdonalds krakow', 'orlen 123', 'biedronka 5', 'kino helios', 'apteka doz'].map((x) => of(x)),
    ).toEqual([true, true, true, true, true]);
    expect(['netflix com', 'tauron sprzedaz', 'czynsz wspolnota'].map((x) => of(x))).toEqual([
      false,
      false,
      false,
    ]);
    expect(of('biedronka zwrot', 50)).toBe(false);
    expect(of('wynagrodzenie firma', 9000)).toBe(false);
  });
  it('is told by the category when the company is not known', () => {
    expect(of('smaczny kat', -50, 'eatingOut')).toBe(true);
    expect(of('smaczny kat')).toBe(false);
    expect(of('silownia karnet', -50, 'fun')).toBe(false);
    // A subscription put into an envelope of food stays one.
    expect(of('netflix com', -50, 'food')).toBe(false);
  });
});

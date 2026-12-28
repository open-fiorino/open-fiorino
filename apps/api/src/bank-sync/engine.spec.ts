import { describe, expect, it } from 'vitest';
import { balanceOf, fetchFrom, planNext, rowOf, statementOf } from './engine.js';
import type { Fault, SourceTransaction } from './source.js';

const TODAY = '2026-12-28';
const tx = (more: SourceTransaction = {}): SourceTransaction => ({
  entry_reference: 'r1',
  transaction_amount: { currency: 'PLN', amount: '87.45' },
  credit_debit_indicator: 'DBIT',
  status: 'BOOK',
  booking_date: '2026-12-05',
  transaction_date: '2026-12-03',
  creditor: { name: ' Sklep  Przykład ' },
  creditor_account: { iban: 'PL61109010140000071219812874' },
  debtor: { name: 'Ola' },
  remittance_information: ['Zakupy', null, 'grudzień'],
  ...more,
});

describe('a transaction of the bank as a row', () => {
  it('money out names who got it, money in who sent it', () => {
    expect(rowOf(tx(), 'PLN')).toEqual({
      date: '2026-12-03',
      booked: '2026-12-05',
      amount: -87.45,
      description: 'Zakupy grudzień',
      counterparty: 'Sklep Przykład',
      counterAccount: '61109010140000071219812874',
      balance: null,
      ref: 'r1',
    });
    const income = rowOf(
      tx({ credit_debit_indicator: 'CRDT', debtor_account: { other: { identification: '12 34' } } }),
      'PLN',
    );
    expect(income).toMatchObject({ amount: 87.45, counterparty: 'Ola', counterAccount: '' });
  });

  it('the sign comes from the direction, also when the bank writes a minus itself', () => {
    const minus = { transaction_amount: { currency: 'PLN', amount: '-10.00' } };
    expect(rowOf(tx(minus), 'PLN')!.amount).toBe(-10);
    expect(rowOf(tx({ ...minus, credit_debit_indicator: 'CRDT' }), 'PLN')!.amount).toBe(10);
  });

  it('only what is booked, with a day, an amount, a direction and the currency of the account', () => {
    for (const status of ['PDNG', 'HOLD', 'SCHD', 'RJCT', 'CNCL', 'OTHR', null])
      expect(rowOf(tx({ status }), 'PLN'), String(status)).toBeNull();
    for (const wrong of [
      { booking_date: null, transaction_date: undefined },
      { booking_date: '05.12.2026', transaction_date: '' },
      { transaction_amount: null },
      { transaction_amount: { currency: 'PLN', amount: '1,50' } },
      { transaction_amount: { currency: 'PLN', amount: '0.00' } },
      { credit_debit_indicator: null },
      { transaction_amount: { currency: 'EUR', amount: '5.00' } },
    ] satisfies SourceTransaction[])
      expect(rowOf(tx(wrong), 'PLN'), JSON.stringify(wrong)).toBeNull();
    expect(rowOf(tx({ transaction_amount: { amount: '5' } }), 'EUR')!.amount).toBe(-5);
  });

  it('takes the next day it finds and keeps the day of booking only when it is another one', () => {
    expect(rowOf(tx({ transaction_date: null }), 'PLN')).toMatchObject({ date: '2026-12-05', booked: null });
    expect(
      rowOf(tx({ transaction_date: null, booking_date: null, value_date: '2026-12-06' }), 'PLN'),
    ).toMatchObject({ date: '2026-12-06', booked: null });
  });

  it('without a title: a note, else the party alone, else the kind', () => {
    const bare = tx({ remittance_information: null, bank_transaction_code: { description: 'Opłata' } });
    expect(rowOf({ ...bare, note: 'Notatka' }, 'PLN')!.description).toBe('Notatka');
    expect(rowOf(bare, 'PLN')!.description).toBe('');
    expect(rowOf({ ...bare, creditor: null, entry_reference: ' ' }, 'PLN')).toMatchObject({
      description: 'Opłata',
      counterparty: '',
      ref: null,
    });
    expect(rowOf({ ...bare, creditor: {}, bank_transaction_code: null }, 'PLN')!.description).toBe('');
  });
});

describe('the balance', () => {
  const b = (balance_type: string, amount: string, reference_date?: string, currency?: string) => ({
    balance_type,
    balance_amount: { amount, currency },
    reference_date,
  });

  it('what is booked goes before what may be spent', () => {
    const all = [b('CLAV', '900.00'), b('CLBD', '100.00', '2026-12-27'), b('ITBD', '120.50')];
    expect(balanceOf(all, 'PLN', TODAY)).toEqual({ amount: 120.5, date: TODAY });
    expect(balanceOf(all.slice(0, 2), 'PLN', TODAY)).toEqual({ amount: 100, date: '2026-12-27' });
    expect(balanceOf([b('PRCD', '-5')], 'PLN', TODAY)).toEqual({ amount: -5, date: '2026-12-27' });
  });

  it('is never of a later day, another currency or a guess', () => {
    expect(balanceOf([b('CLBD', '1.00', '2027-01-02')], 'PLN', TODAY)!.date).toBe(TODAY);
    for (const none of [
      [],
      [b('CLBD', '1.00', TODAY, 'EUR')],
      [b('CLBD', 'x')],
      [b('ABCD', '1')],
      [{ balance_type: 'CLBD' }],
    ])
      expect(balanceOf(none, 'PLN', TODAY)).toBeNull();
  });
});

it('a statement has its rows from the oldest and the number of the account', () => {
  const account = { bank: 'mBank', number: '123', currency: 'PLN' };
  const s = statementOf(
    account,
    [tx(), tx({ status: 'PDNG' }), tx({ transaction_date: '2026-12-01' })],
    [],
    TODAY,
  );
  expect(s.rows.map((r) => r.date)).toEqual(['2026-12-01', '2026-12-03']);
  expect(s).toMatchObject({ bankName: 'mBank', account: '123', closingBalance: null, format: 'bank' });
  expect(statementOf({ ...account, number: '' }, [], [], TODAY)).toMatchObject({ account: null, rows: [] });
});

it('the first fetch asks for everything, later ones overlap the last days', () => {
  expect(fetchFrom(null)).toBeNull();
  expect(fetchFrom('2026-12-28')).toBe('2026-12-18');
});

describe('the next fetch', () => {
  const NOW = new Date('2026-12-28T10:00:00Z');
  const fresh = { failures: 0, failingSince: null };
  const hours = (fault: Fault | null, before: Parameters<typeof planNext>[2] = fresh) => {
    const { nextAt } = planNext(NOW, fault, before);
    return nextAt && (nextAt.getTime() - NOW.getTime()) / 3_600_000;
  };

  it('is a day after a good one, which forgets the failures', () => {
    const before = { failures: 5, failingSince: new Date('2026-12-20T10:00:00Z') };
    expect(planNext(NOW, null, before)).toEqual({
      nextAt: new Date('2026-12-29T10:00:00Z'),
      failures: 0,
      failingSince: null,
    });
  });

  it('comes later after each failure, up to a day, and never in a loop', () => {
    let plan = planNext(NOW, 'bank', fresh);
    const gaps = [hours('bank')];
    for (let i = 0; i < 5; i++) {
      gaps.push(hours('bank', plan));
      plan = planNext(NOW, 'bank', plan);
    }
    expect(gaps).toEqual([1, 3, 8, 24, 24, 24]);
    expect(plan).toMatchObject({ failures: 6, failingSince: NOW });
  });

  it('counts the failing days from the first failure', () => {
    const since = new Date('2026-12-25T10:00:00Z');
    expect(planNext(NOW, 'offline', { failures: 3, failingSince: since }).failingSince).toBe(since);
  });

  it('waits six hours at a limit, a day for a wrong key or no access, and for the person at the end of a consent', () => {
    expect(hours('limit')).toBe(6);
    expect(hours('limit', { failures: 2, failingSince: NOW })).toBe(8);
    expect(hours('key')).toBe(24);
    expect(hours('noAccess')).toBe(24);
    expect(hours('expired')).toBeNull();
  });
});

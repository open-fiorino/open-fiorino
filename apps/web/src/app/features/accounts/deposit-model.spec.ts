import { describe, expect, it } from 'vitest';
import { day } from '../../ui';
import {
  type Deposit,
  dayAfter,
  endDefaults,
  ownerText,
  rateText,
  split,
  statusText,
  transferText,
} from './deposit-model';

const deposit = (more: Partial<Deposit> = {}, full: Partial<NonNullable<Deposit['full']>> = {}): Deposit => ({
  id: 1,
  bank: 'Bank Przykładowy',
  currency: 'PLN',
  level: 'full',
  status: 'open',
  value: 10_041.27,
  pln: 10_041.27,
  endOn: '2026-03-31',
  canChange: true,
  full: {
    owner: 3,
    ownerName: 'Ola',
    amount: 10_000,
    rate: 6,
    startOn: '2026-01-01',
    capitalization: 'monthly',
    earned: 41.27,
    outlook: { endOn: '2026-03-31', days: 90, interest: 148.54, tax: 28.24, atEnd: 10_120.3 },
    brokenOffer: 10_041.27,
    outcome: null,
    closedOn: null,
    received: null,
    renewedFrom: null,
    renewedTo: null,
    startTx: null,
    endTx: null,
    ...full,
  },
  ...more,
});

describe('texts of a deposit', () => {
  it('writes the rate with a decimal comma', () => {
    expect(rateText(5.25)).toBe('5,25%');
  });

  it('names the owner, shared, or nobody when seen only by its value', () => {
    expect(ownerText(deposit())).toBe('Ola');
    expect(ownerText(deposit({}, { owner: null }))).toBe('Wspólna');
    expect(ownerText(deposit({}, { ownerName: null }))).toBe('');
    expect(ownerText(deposit({ full: null }))).toBe('');
  });

  it('says what it does now', () => {
    expect(statusText(deposit())).toBe(`do ${day('2026-03-31')}`);
    expect(statusText(deposit({ status: 'coming' }))).toBe(`zacznie się ${day('2026-01-01')}`);
    expect(statusText(deposit({ status: 'waiting' }))).toBe(
      `skończyła się ${day('2026-03-31')}, powiedz, co dalej`,
    );
    const closed = (outcome: 'paid' | 'renewed' | 'broken') =>
      statusText(deposit({ status: 'closed' }, { outcome, closedOn: '2026-04-01' }));
    expect(closed('paid')).toBe(`wypłacona ${day('2026-04-01')}`);
    expect(closed('renewed')).toBe(`odnowiona ${day('2026-04-01')}`);
    expect(closed('broken')).toBe(`zerwana ${day('2026-04-01')}`);
    expect(statusText(deposit({ full: null, endOn: null }))).toBe('');
  });

  it('names a transfer by its account and day', () => {
    const t = {
      id: 9,
      date: '2026-01-02',
      amount: -10_000,
      accountId: 2,
      accountName: 'Konto',
      description: '',
    };
    expect(transferText(t)).toBe(`Konto, ${day('2026-01-02')}`);
  });
});

describe('split', () => {
  it('keeps the ended ones apart', () => {
    const list = [deposit(), deposit({ id: 2, status: 'closed' }), deposit({ id: 3, status: 'waiting' })];
    const { open, closed } = split(list);
    expect(open.map((d) => d.id)).toEqual([1, 3]);
    expect(closed.map((d) => d.id)).toEqual([2]);
  });
});

describe('endDefaults', () => {
  it('pays out the amount at the end the day after the last one', () => {
    expect(endDefaults(deposit(), 'paid', '2026-04-03')).toEqual({
      closedOn: '2026-04-01',
      received: 10_120.3,
    });
    expect(endDefaults(deposit(), 'renewed', '2026-04-03')).toEqual({
      closedOn: '2026-04-01',
      received: 10_120.3,
    });
  });

  it('breaks it today with what the bank usually gives back', () => {
    expect(endDefaults(deposit(), 'broken', '2026-02-15')).toEqual({
      closedOn: '2026-02-15',
      received: 10_041.27,
    });
    // After the last day or before the first one it can only be broken on the last day.
    expect(endDefaults(deposit(), 'broken', '2026-05-01').closedOn).toBe('2026-03-31');
    expect(endDefaults(deposit(), 'broken', '2026-01-01').closedOn).toBe('2026-03-31');
    expect(endDefaults(deposit({}, { brokenOffer: null }), 'broken', '2026-02-15').received).toBe(10_000);
  });

  it('finds the day after, also across a year', () => {
    expect(dayAfter('2026-12-31')).toBe('2027-01-01');
    expect(dayAfter('2028-02-28')).toBe('2028-02-29');
  });
});

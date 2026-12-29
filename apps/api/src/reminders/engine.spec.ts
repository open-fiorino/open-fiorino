import { describe, expect, it } from 'vitest';
import {
  bankReminders,
  dayText,
  depositReminders,
  due,
  envelopeReminders,
  ikeReminder,
  ofMethod,
  ownReminder,
  paymentReminders,
  pitReminder,
  priceReminders,
  rateReminders,
  type Reminder,
  statementReminders,
} from './engine.js';

const all = () => true;
const own = (id: number, day: string, title = `Przypomnienie ${id}`) => ownReminder({ id, title, day });

describe('due', () => {
  it('shows a reminder from its day on, not before', () => {
    const list = [own(1, '2026-12-22'), own(2, '2026-12-23')];
    expect(due(list, [], '2026-12-21', [], all)).toEqual([]);
    expect(due(list, [], '2026-12-22', [], all).map((r) => r.key)).toEqual(['own:1']);
    expect(due(list, [], '2026-12-30', [], all).map((r) => r.key)).toEqual(['own:1', 'own:2']);
  });

  it('stops after the last day of a reminder with an end', () => {
    const ike = ikeReminder('2026-12-31', ['ikze', 'ike'])!;
    expect(due([ike], [], '2026-12-31', [], all)).toHaveLength(1);
    expect(due([ike], [], '2027-01-01', [], all)).toEqual([]);
  });

  it('hides closed ones and those put off past the day', () => {
    const list = [own(1, '2026-12-01'), own(2, '2026-12-01'), own(3, '2026-12-01')];
    const marks = [
      { key: 'own:1', snoozedUntil: null, closed: true },
      { key: 'own:2', snoozedUntil: '2026-12-23', closed: false },
    ];
    expect(due(list, marks, '2026-12-22', [], all).map((r) => r.key)).toEqual(['own:3']);
    expect(due(list, marks, '2026-12-23', [], all).map((r) => r.key)).toEqual(['own:2', 'own:3']);
  });

  it('leaves out switched off kinds and pillars that are off', () => {
    const list: Reminder[] = [
      own(1, '2026-12-01'),
      ikeReminder('2026-12-22', ['ikze', 'ike'])!,
      ...statementReminders([{ id: 4, name: 'Konto', lastDate: '2026-11-01' }], '2026-12-22', 30),
    ];
    expect(due(list, [], '2026-12-22', ['own'], all).map((r) => r.kind)).toEqual(['statement', 'ike']);
    const noInvesting = due(list, [], '2026-12-22', [], (f) => f !== 'investing');
    expect(noInvesting.map((r) => r.kind)).toEqual(['own', 'statement']);
  });
});

describe('bankReminders', () => {
  const DAY = '2026-12-28';
  const mbank = {
    id: 3,
    bank: 'mBank',
    validUntil: '2027-06-01',
    failingSince: null,
    expired: false,
    automatic: true,
  };
  const shown = (c: Partial<typeof mbank> | { failingSince: string }, day = DAY) =>
    due(bankReminders([{ ...mbank, ...c }], day), [], day, [], all).map((r) => [r.key, r.text, r.action]);

  it('a connection that works says nothing', () => {
    expect(shown({})).toEqual([]);
  });

  it('shows from a week before the end of the consent and stays after it', () => {
    expect(shown({ validUntil: '2027-01-05' })).toEqual([]);
    expect(shown({ validUntil: '2027-01-04' })).toEqual([
      ['bank:3:2026-12-28', expect.stringContaining('kończy się 4 stycznia 2027'), 'Odnów'],
    ]);
    expect(shown({ validUntil: DAY })).toEqual([
      ['bank:3:2026-12-28', expect.stringContaining('wygasła'), 'Odnów'],
    ]);
    expect(shown({ validUntil: '2026-10-01', automatic: false })).toHaveLength(1);
  });

  it('a consent the bank ended early shows at once', () => {
    expect(shown({ expired: true, failingSince: DAY })).toEqual([
      ['bank:3:2026-12-28', expect.stringContaining('wygasła'), 'Odnów'],
    ]);
  });

  it('failures are worth a word after three days, and only when it fetches by itself', () => {
    expect(shown({ failingSince: '2026-12-26' })).toEqual([]);
    expect(shown({ failingSince: '2026-12-25' })).toEqual([
      ['bank:3:2026-12-25', 'Od 25 grudnia nie udaje się pobrać transakcji z mBank', 'Zobacz'],
    ]);
    expect(shown({ failingSince: '2026-12-25', automatic: false })).toEqual([]);
  });
});

describe('ikeReminder', () => {
  it('runs the last two weeks of the year for someone with IKE or IKZE', () => {
    expect(ikeReminder('2026-03-01', ['ikze', 'ike'])).toMatchObject({
      key: 'ike:2026',
      from: '2026-12-17',
      until: '2026-12-31',
      text: 'Do 31 grudnia wpłaty na IKE i IKZE za 2026',
      feature: 'investing',
    });
    expect(ikeReminder('2026-12-20', [])).toBeNull();
    expect(ikeReminder('2026-12-20', ['ike'])!.text).toBe('Do 31 grudnia wpłaty na IKE za 2026');
  });
});

describe('pitReminder', () => {
  it('is about the year before, two weeks ahead of the deadline', () => {
    expect(pitReminder('2027-04-20', (y) => `${y + 1}-04-30`)).toMatchObject({
      key: 'pit:2026',
      from: '2027-04-16',
      until: '2027-04-30',
      text: 'Zeznanie roczne i podatek za 2026 do 30 kwietnia',
    });
  });
});

describe('paymentReminders', () => {
  it('turns payments and instalments into reminders three days ahead, without incomes', () => {
    const list = paymentReminders(
      [
        { date: '2026-12-24', kind: 'payment', name: 'Prąd', amount: 120.5, billId: 3, loanId: null },
        { date: '2026-12-25', kind: 'loan', name: 'Dom', amount: 2345.67, billId: null, loanId: 7 },
        { date: '2026-12-24', kind: 'income', name: 'Pensja', amount: 5000, billId: 9, loanId: null },
      ],
      '2026-12-22',
    );
    expect(list).toEqual([
      expect.objectContaining({
        key: 'bill:3:2026-12-24',
        kind: 'payment',
        text: 'Płatność Prąd: 120,50 zł, 24 grudnia',
        title: 'Prąd',
        date: '2026-12-24',
        amount: 120.5,
        from: '2026-12-21',
        until: '2026-12-24',
        feature: 'saving',
        link: '/bills',
      }),
      expect.objectContaining({
        key: 'loan:7:2026-12-25',
        kind: 'loan',
        text: 'Rata kredytu Dom: 2345,67 zł, 25 grudnia',
        title: 'Rata: Dom',
        date: '2026-12-25',
        feature: 'loans',
        link: '/loans',
      }),
    ]);
  });
});

describe('statementReminders', () => {
  it('starts the day a statement gets old and keys it by its last day', () => {
    const [r] = statementReminders([{ id: 4, name: 'Konto Ola', lastDate: '2026-10-02' }], '2026-12-22', 30);
    expect(r).toMatchObject({
      key: 'statement:4:2026-10-02',
      from: '2026-11-02',
      until: '2026-12-01',
      text: 'Wyciąg z konta Konto Ola kończy się 2 października',
      title: 'Wyciąg: Konto Ola',
      note: 'Ostatni z 2 października',
      date: null,
    });
  });

  it('stops 30 days after it first showed; a newer statement that got old shows again', () => {
    const old = statementReminders([{ id: 4, name: 'Konto', lastDate: '2026-10-02' }], '2026-12-22', 30);
    expect(due(old, [], '2026-11-02', [], all)).toHaveLength(1);
    expect(due(old, [], '2026-12-01', [], all)).toHaveLength(1);
    expect(due(old, [], '2026-12-02', [], all)).toEqual([]);
    const newer = statementReminders([{ id: 4, name: 'Konto', lastDate: '2026-11-20' }], '2026-12-22', 30);
    expect(due(newer, [], '2026-12-20', [], all)).toEqual([]);
    expect(due(newer, [], '2026-12-21', [], all).map((r) => r.key)).toEqual(['statement:4:2026-11-20']);
  });
});

describe('dayText', () => {
  it('adds the year only when it is another one', () => {
    expect(dayText('2026-12-24', '2026-12-22')).toBe('24 grudnia');
    expect(dayText('2027-01-02', '2026-12-22')).toBe('2 stycznia 2027');
  });
});

describe('envelopeReminders', () => {
  it('names only envelopes above plan, until the month ends', () => {
    const list = envelopeReminders(
      [
        { id: 1, name: 'Jedzenie', left: -12.5 },
        { id: 2, name: 'Transport', left: 0 },
      ],
      '2028-02-10',
    );
    expect(list).toEqual([
      expect.objectContaining({
        key: 'envelope:1:2028-02',
        text: 'Koperta Jedzenie: za dużo o 12,50 zł',
        from: '2028-02-01',
        until: '2028-02-29',
      }),
    ]);
  });
});

describe('rateReminders', () => {
  it('starts 60 days before the fixed rate ends', () => {
    const [r] = rateReminders([{ id: 4, name: 'Dom', fixedUntil: '2027-03-01' }], '2026-12-31');
    expect(r).toMatchObject({
      key: 'rate:4:2027-03-01',
      from: '2026-12-31',
      until: '2027-03-01',
      link: '/loans/4',
      text: 'Kredyt Dom: stałe oprocentowanie do 1 marca 2027',
    });
  });
});

describe('depositReminders', () => {
  const deposit = { id: 5, bank: 'Bank Przykładowy', endOn: '2027-01-10', currency: 'PLN', atEnd: 10_119.83 };
  it('starts 7 days before the last day and leads to the deposit until the person says what happened', () => {
    const [r] = depositReminders([deposit], '2027-01-03');
    expect(r).toMatchObject({
      key: 'deposit:5:2027-01-10',
      kind: 'deposit',
      from: '2027-01-03',
      until: null,
      amount: 10_119.83,
      link: '/accounts/deposits/5',
      text: 'Lokata w Bank Przykładowy kończy się 10 stycznia. Powiedz, co z nią dalej.',
    });
    expect(due([r!], [], '2027-01-02', [], all)).toEqual([]);
    expect(due([r!], [], '2027-02-01', [], all)).toHaveLength(1);
  });

  it('says it ended once past, without an amount in another currency', () => {
    const [r] = depositReminders([{ ...deposit, currency: 'EUR' }], '2027-01-11');
    expect(r).toMatchObject({ amount: null, text: expect.stringContaining('skończyła się') });
  });
});

describe('priceReminders', () => {
  const alert = {
    id: 7,
    instrumentId: 3,
    name: 'Spółka',
    direction: 'above' as const,
    price: 100,
    currency: 'PLN',
    firedOn: '2026-12-23',
    firedClose: 101.5,
  };

  it('says the close, its day and the price waited for, until closed', () => {
    const [r] = priceReminders([alert], '2026-12-24');
    expect(r).toMatchObject({
      key: 'price:7',
      from: '2026-12-23',
      until: null,
      link: '/investments/assets/3',
    });
    expect(r!.text).toBe('Spółka: kurs 101,50 zł (23 grudnia), czekasz na co najmniej 100,00 zł');
  });

  it('keeps the currency of the quotes and small prices, and zloty when it is not known', () => {
    const text = (a: object) =>
      priceReminders([{ ...alert, direction: 'below', ...a }], '2027-01-02')[0]!.text;
    expect(text({ currency: 'USD', price: 0.0125, firedClose: 0.01 })).toBe(
      'Spółka: kurs 0,01 USD (23 grudnia 2026), czekasz na najwyżej 0,0125 USD',
    );
    expect(text({ currency: null })).toContain('100,00 zł');
  });
});

describe('ofMethod', () => {
  const DAY = '2026-12-22';
  const list: Reminder[] = [
    ...paymentReminders(
      [
        { date: '2026-12-24', kind: 'payment', name: 'Prąd', amount: 120.5, billId: 3, loanId: null },
        { date: '2026-12-25', kind: 'loan', name: 'Dom', amount: 2345.67, billId: null, loanId: 7 },
      ],
      DAY,
    ),
    ...envelopeReminders([{ id: 2, name: 'Jedzenie', left: -10 }], DAY),
    ...statementReminders([{ id: 4, name: 'Konto', lastDate: '2026-11-01' }], DAY, 30),
  ];
  const kinds = (budget: 'envelopes' | '503020' | 'none', bills: boolean) =>
    ofMethod(list, { budget, bills }).map((r) => r.kind);

  it('keeps everything with envelopes', () => {
    expect(kinds('envelopes', true)).toEqual(['payment', 'loan', 'envelope', 'statement']);
  });

  it('has no envelopes over their amount without envelopes', () => {
    expect(kinds('503020', true)).toEqual(['payment', 'loan', 'statement']);
    expect(kinds('none', true)).toEqual(['payment', 'loan', 'statement']);
  });

  it('has no payments while they are off, but keeps loan installments', () => {
    expect(kinds('none', false)).toEqual(['loan', 'statement']);
  });
});

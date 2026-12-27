import { describe, expect, it } from 'vitest';
import { span } from '../../ui';
import {
  referenceIn,
  wiborMonths,
  afterTax,
  beforeTax,
  byYear,
  capitalFrom,
  compareSchedules,
  costText,
  type Installment,
  installmentsBetween,
  type Loan,
  type Payment,
  payerText,
  paymentText,
  rateGap,
  ratePeriods,
  rateText,
  readSchedule,
  yearBars,
} from './model';

const row = (
  date: string,
  principal: number,
  interest: number,
  balance: number,
  overpayment = 0,
): Installment => ({
  n: 0,
  date,
  rate: 5,
  payment: principal + interest,
  interest,
  principal,
  overpayment,
  balance,
});

const words = (n: number) => span(n).replace(/\u00a0/g, ' ');

describe('loan model', () => {
  it('groups installments by year', () => {
    const years = byYear([
      row('2024-11-15', 100.1, 10.2, 900),
      row('2024-12-15', 100.2, 9.1, 700, 100),
      row('2025-01-15', 100.3, 8.0, 599.7),
    ]);
    expect(
      years.map((y) => [y.year, y.principal, y.interest, y.overpayment, y.balance, y.months.length]),
    ).toEqual([
      ['2024', 200.3, 19.3, 100, 700, 2],
      ['2025', 100.3, 8, 0, 599.7, 1],
    ]);
  });

  it('says how long', () => {
    expect(words(360)).toBe('30 lat');
    expect(words(14)).toBe('1 rok i 2 miesiące');
    expect(words(5)).toBe('5 miesięcy');
    expect(words(26)).toBe('2 lata i 2 miesiące');
  });
});

/** A 10-year loan with uneven grosze, a rate change and an overpayment, like the API sends it. */
function longSchedule(): Installment[] {
  const rows: Installment[] = [];
  let balance = 23_456_789;
  for (let n = 1; balance > 0; n++) {
    const rate = n < 40 ? 7.05 : 5.83;
    const interest = Math.round((balance * rate) / 1200);
    const principal = Math.min(balance, 210_000 - interest);
    const overpayment = n === 30 ? Math.min(1_234_567, balance - principal) : 0;
    balance -= principal + overpayment;
    const date = `${2021 + Math.floor((n + 6) / 12)}-${String(((n + 6) % 12) + 1).padStart(2, '0')}-15`;
    rows.push({
      n,
      date,
      rate,
      payment: (principal + interest) / 100,
      interest: interest / 100,
      principal: principal / 100,
      overpayment: overpayment / 100,
      balance: balance / 100,
    });
  }
  return rows;
}

describe('year by year chart', () => {
  const rows = longSchedule();
  const bars = yearBars(rows, '2024-06-20');
  const cents = (xs: number[]) => xs.reduce((s, x) => s + Math.round(x * 100), 0);
  const part = (name: string) => cents(bars.map((b) => b.stack!.find((g) => g.name === name)!.value));

  it('adds up to the schedule', () => {
    expect(part('odsetki')).toBe(cents(rows.map((r) => r.interest)));
    expect(part('kapitał w ratach')).toBe(cents(rows.map((r) => r.principal)));
    expect(part('nadpłaty')).toBe(cents(rows.map((r) => r.overpayment)));
    expect(part('kapitał w ratach') + part('nadpłaty')).toBe(23_456_789);
    expect(cents(bars.map((b) => b.value!))).toBe(
      cents(rows.map((r) => r.payment)) + cents(rows.map((r) => r.overpayment)),
    );
    for (const b of bars) expect(cents(b.stack!.map((g) => g.value))).toBe(cents([b.value!]));
  });

  it('marks the years not over yet', () => {
    expect(bars.map((b) => b.label)).toEqual(byYear(rows).map((y) => y.year));
    expect(bars.filter((b) => !b.faded).map((b) => b.label)).toEqual(['2021', '2022', '2023']);
    expect(bars[3].name).toBe('2024, część to prognoza');
    expect(bars[4].name).toBe('2025, prognoza');
  });

  it('finds where capital outweighs interest for good', () => {
    const from = capitalFrom(rows)!;
    const at = rows.indexOf(from);
    expect(rows.slice(at).every((r) => r.principal > r.interest)).toBe(true);
    expect(rows[at - 1].principal).toBeLessThanOrEqual(rows[at - 1].interest);
    const grace = [
      row('2024-01-15', 0, 10, 1000),
      row('2024-02-15', 500, 10, 500),
      row('2024-03-15', 500, 5, 0),
    ];
    expect(capitalFrom(grace)).toBe(grace[1]);
    expect(capitalFrom([row('2024-01-15', 5, 10, 1000)])).toBeNull();
  });

  it('splits the schedule into rate periods', () => {
    const periods = ratePeriods(rows);
    expect(periods.map((p) => [p.from, p.rate, p.count])).toEqual([
      [rows[0].date, 7.05, 39],
      [rows[39].date, 5.83, rows.length - 39],
    ]);
    expect(periods[0].to).toBe(rows[38].date);
    expect(periods[1].to).toBe(rows.at(-1)!.date);
    expect(periods[0].min).toBe(2100);
    expect(periods[0].max).toBe(2100);
    expect(periods[1].min).toBeLessThan(2100);
  });
});

describe('rate', () => {
  const loan = (o: Partial<Loan>): Loan => ({
    id: 1,
    name: 'Dom',
    bank: '',
    amount: 1000,
    firstDue: '2024-01-15',
    months: 12,
    rate: 7.05,
    kind: 'equal',
    rateType: 'fixed',
    fixedUntil: null,
    indexName: '',
    indexRate: null,
    margin: null,
    signed: null,
    payouts: [],
    costs: [],
    dayCount: 'months',
    workingDays: false,
    payment: null,
    grace: 0,
    feePercent: null,
    feeUntil: null,
    homeValue: null,
    payer: null,
    accountId: null,
    dueDay: null,
    payerName: null,
    accountName: null,
    canChange: true,
    canUpload: true,
    ...o,
  });

  it('describes a fixed, periodic and variable rate', () => {
    expect(rateText(loan({}))).toBe('Stałe 7,05%');
    expect(
      rateText(loan({ rateType: 'periodic', fixedUntil: '2028-06-30', indexName: 'WIBOR 6M', margin: 2.1 })),
    ).toMatch(/^Stałe 7,05% do 30\u00a0cze\u00a02028, potem WIBOR 6M plus marża 2,1%$/);
    expect(rateText(loan({ rateType: 'variable', margin: 2 }))).toBe('Zmienne: wskaźnik plus marża 2%');
  });

  it('compares the loan with another rate in percentage points', () => {
    expect(rateGap(7.05, 5.9)).toBe(1.15);
    expect(rateGap(4, 6.5)).toBe(-2.5);
  });
});

describe('payment', () => {
  const p: Payment = {
    n: 3,
    due: '2026-12-15',
    payment: 2650,
    principal: 574.26,
    interest: 2075.74,
    state: 'waiting',
    pinned: false,
    tx: null,
  };
  it('says the state of this month’s installment', () => {
    expect(paymentText(p)).toBe('Rata za grudzień, termin 15\u00a0gru\u00a02026');
    expect(paymentText({ ...p, state: 'late' })).toBe(
      'Rata za grudzień, termin 15\u00a0gru\u00a02026; do 20\u00a0gru\u00a02026 jej nie było na wyciągu',
    );
    expect(
      paymentText({
        ...p,
        state: 'paid',
        tx: { id: 1, date: '2026-12-14', amount: -2650, account: 'Konto' },
      }),
    ).toBe('Rata za grudzień, pobrana 14\u00a0gru\u00a02026');
    expect(paymentText({ ...p, state: 'paid' })).toBe('Rata za grudzień, pobrana');
  });
  it('names who repays', () => {
    expect(payerText({ payer: 'joint', payerName: null })).toBe('Wspólnie');
    expect(payerText({ payer: 2, payerName: 'Ola' })).toBe('Ola');
    expect(payerText({ payer: null, payerName: null })).toBe('');
  });
});

describe('installmentsBetween', () => {
  it('counts both days', () => {
    expect(installmentsBetween('2026-02-10', '2056-01-10')).toBe(360);
    expect(installmentsBetween('2026-02-10', '2026-02-10')).toBe(1);
  });
  it('takes the 31st in a shorter month and a day moved by a holiday', () => {
    expect(installmentsBetween('2026-01-31', '2026-02-28')).toBe(2);
    expect(installmentsBetween('2026-02-10', '2026-05-11')).toBe(4);
    expect(installmentsBetween('2026-01-31', '2026-06-01')).toBe(5);
  });
  it('is 0 when the last comes first and nothing without a day', () => {
    expect(installmentsBetween('2026-02-10', '2026-01-10')).toBe(0);
    expect(installmentsBetween('', '2026-01-10')).toBeNull();
  });
});

describe('readSchedule and compareSchedules', () => {
  const text =
    'Data\tRata\tKapitał\tOdsetki\tSaldo\n10.01.2026\t1 200,50\t200,50\t1 000,00\t9 799,50\n2026-02-10;1200.50\n';
  it('reads installments copied from a bank', () => {
    expect(readSchedule(text)).toEqual([
      { date: '2026-01-10', payment: 1200.5, balance: 9799.5 },
      { date: '2026-02-10', payment: 1200.5, balance: null },
    ]);
  });
  it('skips lines without a day or an amount', () => {
    expect(readSchedule('Razem 1 200,50\n10.01.2026 rata\n')).toEqual([]);
  });
  it('takes the nearest installment of two', () => {
    const own = [row('2026-01-05', 1, 0, 0), row('2026-01-11', 2, 0, 0)];
    expect(compareSchedules([{ date: '2026-01-10', payment: 2, balance: null }], own)[0]!.own).toBe(own[1]);
    expect(compareSchedules([{ date: '2026-01-06', payment: 1, balance: null }], own)[0]!.own).toBe(own[0]);
  });
  it('says what differs, a grosz aside', () => {
    const own = [row('2026-01-12', 200.51, 1000, 9799.49), row('2026-02-10', 205, 1000, 9594)];
    const rows = compareSchedules(
      [...readSchedule(text), { date: '2027-01-01', payment: 1, balance: 1 }],
      own,
    );
    expect(rows.map((r) => [r.own?.date ?? null, r.payment, r.balance])).toEqual([
      ['2026-01-12', 0, 0],
      ['2026-02-10', -4.5, 0],
      [null, 0, 0],
    ]);
  });
});

describe('costText', () => {
  it('says what a cost is, how it is paid and when', () => {
    const cost = { kind: 'life', amount: 1, way: 'monthly', date: '2026-01-10', until: null } as const;
    expect(costText(cost)).toBe('Ubezpieczenie na życie, osobno, co miesiąc, 10\u00a0sty\u00a02026');
    expect(costText({ ...cost, until: '2026-05-10' })).toContain('10\u00a0maj\u00a02026');
  });
});

describe('tax on savings', () => {
  it('takes 19% off and adds it back', () => {
    expect(afterTax(5.35)).toBe(4.33);
    expect(beforeTax(4.05)).toBe(5);
  });
});

describe('the reference rate in a period', () => {
  const list = [
    { since: '2025-01-01', rate: 5.75 },
    { since: '2025-07-03', rate: 4 },
  ];
  const plain = (from: string, to: string) => referenceIn(list, { from, to }).replace(/\u00a0/g, ' ');
  it('is one rate, a range when it moved, or nothing before the first known', () => {
    expect(plain('2025-02-10', '2025-06-10')).toBe('5,75%');
    expect(plain('2025-02-10', '2025-07-03')).toBe('4% – 5,75%');
    expect(plain('2025-08-10', '2026-06-10')).toBe('4%');
    expect(plain('2024-02-10', '2024-06-10')).toBe('');
    expect(plain('2024-12-10', '2025-06-10')).toBe('5,75%');
  });
});

describe('the length of WIBOR an index is for', () => {
  it('knows the ways people write it and refuses the rest', () => {
    for (const name of ['WIBOR 3M', 'wibor3m', ' Wibor 3 M ', 'WIBOR-3M'])
      expect(wiborMonths(name), name).toBe(3);
    expect([wiborMonths('WIBOR 1M'), wiborMonths('WIBOR 6M')]).toEqual([1, 6]);
    for (const name of ['POLSTR 1M', 'WIBOR 1Y', 'WIBOR', 'WIBOR 2M', 'WIBOR 13M', 'WIBOR 3M + marża', ''])
      expect(wiborMonths(name), name).toBeNull();
  });
});

import { type Bar, day, monthName, plural, quantity } from '../../ui';
import { tr } from '../../core/i18n';

export type LoanKind = 'equal' | 'decreasing';
export type Effect = 'shorter' | 'lower';
export type RateType = 'fixed' | 'periodic' | 'variable';

export interface Loan {
  id: number;
  name: string;
  bank: string;
  amount: number;
  firstDue: string;
  months: number;
  rate: number;
  kind: LoanKind;
  rateType: RateType;
  fixedUntil: string | null;
  indexName: string;
  indexRate: number | null;
  margin: number | null;
  grace: number;
  feePercent: number | null;
  feeUntil: string | null;
  homeValue: number | null;
  /** A person of the household, `joint` for everyone together, or not said. */
  payer: number | 'joint' | null;
  /** Null also when the account is hidden from the person looking. */
  accountId: number | null;
  dueDay: number | null;
  envelopeId: number | null;
  payerName: string | null;
  accountName: string | null;
  envelopeName: string | null;
  /** The member may change the loan: shared, or their own. */
  canChange: boolean;
}

/** People, accounts and envelopes the loan form offers. */
export interface LoanChoices {
  people: { id: number; name: string }[];
  accounts: { id: number; name: string }[];
  envelopes: { id: number; name: string }[];
}

export type PaymentState = 'paid' | 'waiting' | 'late';

/** One installment with its state and the bank transaction that paid it. */
export interface Payment {
  n: number;
  due: string;
  payment: number;
  principal: number;
  interest: number;
  state: PaymentState;
  pinned: boolean;
  tx: { id: number; date: string; amount: number; account: string } | null;
}

/** What the form would save, as the list shows it. */
export interface Preview {
  balance: number;
  payment: number;
  dueRate: number;
  dueDate: string | null;
  firstPayment: number;
  paidCount: number;
  leftCount: number;
  end: string | null;
  totalInterest: number;
}

export interface LoanSummary extends Loan {
  balance: number;
  payment: number;
  paidCount: number;
  leftCount: number;
  end: string | null;
}

export interface LoanEvent {
  id: number;
  type: 'overpayment' | 'rate' | 'balance';
  date: string;
  amount: number | null;
  rate: number | null;
  effect: Effect | null;
  /** What an overpayment changed against the schedule without it. */
  result: { savedInterest: number; fewerMonths: number; lowerPayment: number } | null;
}

export interface Installment {
  n: number;
  date: string;
  rate: number;
  payment: number;
  interest: number;
  principal: number;
  overpayment: number;
  balance: number;
}

export interface Totals {
  interest: number;
  overpayments: number;
  count: number;
  end: string | null;
}

export interface LoanDetails {
  loan: Loan;
  events: LoanEvent[];
  today: string;
  /** Index plus margin assumed after `from`; null for a fixed rate. */
  forecast: { rate: number; from: string } | null;
  schedule: Installment[];
  /** The installment collected this month; only with an account the person sees. */
  installment: Payment | null;
  status: {
    balance: number;
    paidCount: number;
    leftCount: number;
    paidPrincipal: number;
    paidInterest: number;
    paidOverpayments: number;
    interestLeft: number;
    current: Installment | null;
    next: Installment | null;
    last: Installment | null;
  };
  totals: Totals;
  withoutOverpayments: { totals: Totals; dates: string[]; balance: number[] } | null;
}

export interface Simulation {
  before: Totals & { payment: number | null };
  after: Totals & { payment: number | null };
  savedInterest: number;
  fewerMonths: number;
  fee: number;
  net: number;
}

export interface AnnexResult {
  payment: number;
  newPayment: number;
  monthly: number;
  payback: number | null;
  periodGain: number;
  wholeGain: number;
  verdict: 'pays' | 'long' | 'no';
  end: string | null;
}

export const KINDS = [
  { value: 'equal' as LoanKind, label: tr('loans.kindEqual') },
  { value: 'decreasing' as LoanKind, label: tr('loans.kindDecreasing') },
];
export const RATE_TYPES = [
  { value: 'fixed' as RateType, label: tr('loans.rateFixed') },
  { value: 'periodic' as RateType, label: tr('loans.ratePeriodic') },
  { value: 'variable' as RateType, label: tr('loans.rateVariable') },
];
export const EFFECTS = [
  { value: 'shorter' as Effect, label: tr('loans.effectShorter') },
  { value: 'lower' as Effect, label: tr('loans.effectLower') },
];

export interface Year {
  year: string;
  payment: number;
  principal: number;
  interest: number;
  overpayment: number;
  balance: number;
  months: Installment[];
}

const add = (a: number, b: number) => Math.round((a + b) * 100) / 100;

/** Installments grouped by calendar year, with the balance at the year's end. */
export function byYear(rows: Installment[]): Year[] {
  const out: Year[] = [];
  for (const r of rows) {
    const year = r.date.slice(0, 4);
    let y = out[out.length - 1];
    if (y?.year !== year) {
      y = { year, payment: 0, principal: 0, interest: 0, overpayment: 0, balance: 0, months: [] };
      out.push(y);
    }
    y.payment = add(y.payment, r.payment);
    y.principal = add(y.principal, r.principal);
    y.interest = add(y.interest, r.interest);
    y.overpayment = add(y.overpayment, r.overpayment);
    y.balance = r.balance;
    y.months.push(r);
  }
  return out;
}

/** One bar a year: capital, overpayments and interest stacked; years not over yet are striped. */
export function yearBars(rows: Installment[], today: string): Bar[] {
  return byYear(rows).map((y) => {
    const future = y.months[y.months.length - 1].date > today;
    const ahead = y.months[0].date > today ? tr('loans.forecastInline') : tr('loans.partForecast');
    return {
      label: y.year,
      name: future ? `${y.year}, ${ahead}` : y.year,
      value: add(add(y.principal, y.overpayment), y.interest),
      faded: future,
      stack: [
        { name: tr('loans.principalInInstallmentsInline'), value: y.principal, tone: 'ink' },
        { name: tr('loans.overpaymentsInline'), value: y.overpayment, tone: 'soft' },
        { name: tr('loans.interestInline'), value: y.interest, tone: 'muted' },
      ],
    };
  });
}

/** The installment from which on capital outweighs interest in every one; null when it never does. */
export function capitalFrom(rows: Installment[]): Installment | null {
  let i = rows.length;
  while (i > 0 && rows[i - 1].principal > rows[i - 1].interest) i--;
  return rows[i] ?? null;
}

export interface RatePeriod {
  from: string;
  to: string;
  rate: number;
  /** Lowest and highest installment at this rate. */
  min: number;
  max: number;
  count: number;
}

/** Runs of installments at the same rate. */
export function ratePeriods(rows: Installment[]): RatePeriod[] {
  const out: RatePeriod[] = [];
  for (const r of rows) {
    const p = out[out.length - 1];
    if (p?.rate === r.rate) {
      p.to = r.date;
      p.min = Math.min(p.min, r.payment);
      p.max = Math.max(p.max, r.payment);
      p.count++;
    } else out.push({ from: r.date, to: r.date, rate: r.rate, min: r.payment, max: r.payment, count: 1 });
  }
  return out;
}

const pct = (x: number) => `${quantity(x)}%`;

/** `Stałe 7,05% do 30 czerwca 2028, potem WIBOR 6M plus marża 2,1%` style rate of a loan. */
export function rateText(l: Loan): string {
  const index = tr('loans.indexPlusMargin', {
    indexName: l.indexName || tr('loans.indexWord'),
    margin: pct(l.margin ?? 0),
  });
  if (l.rateType === 'periodic')
    return tr('loans.periodicTerms', { rate: pct(l.rate), fixedUntil: day(l.fixedUntil!), index });
  if (l.rateType === 'variable') return tr('loans.variableTerms', { index });
  return tr('loans.fixedTerms', { rate: pct(l.rate) });
}

/** Percentage points between the loan's rate and another one; positive when the loan's is higher. */
export function rateGap(loanRate: number, other: number): number {
  return Math.round((loanRate - other) * 100) / 100;
}

/** `12 lat i 3 miesiące` style length of a number of months. */
export function span(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [y ? plural(y, 'loans.yearCount') : '', m ? plural(m, 'common.monthCount') : ''].filter(
    Boolean,
  );
  return parts.join(tr('loans.and')) || plural(0, 'common.monthCount');
}

/** `Ania`, `wspólnie` or nothing said. */
export function payerText(l: Pick<Loan, 'payer' | 'payerName'>): string {
  if (l.payer === 'joint') return tr('loans.together');
  return l.payerName ?? '';
}

/** The state of an installment in one word, with the colour of its pill. */
export const PAYMENT_STATES: Record<PaymentState, { label: string; kind: 'ok' | 'neutral' | 'err' }> = {
  paid: { label: tr('loans.statePaid'), kind: 'ok' },
  waiting: { label: tr('loans.stateWaiting'), kind: 'neutral' },
  late: { label: tr('loans.stateLate'), kind: 'err' },
};

/** `Rata za grudzień, pobrana 14 grudnia 2026` style detail beside the state. */
export function paymentText(p: Payment): string {
  const head = tr('loans.installmentFor', { due: monthName(p.due) });
  if (p.state === 'paid') return tr('loans.paidDetail', { head, date: day(p.tx!.date) });
  if (p.state === 'late')
    return tr('loans.lateDetail', { head, due: day(p.due), until: day(addDays(p.due, 5)) });
  return tr('loans.dueDetail', { head, due: day(p.due) });
}

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

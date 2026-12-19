import { day, monthName, plural, quantity } from '../../ui';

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
  { value: 'equal' as LoanKind, label: 'Raty równe' },
  { value: 'decreasing' as LoanKind, label: 'Raty malejące' },
];
export const RATE_TYPES = [
  { value: 'fixed' as RateType, label: 'Stałe' },
  { value: 'periodic' as RateType, label: 'Okresowo stałe' },
  { value: 'variable' as RateType, label: 'Zmienne' },
];
export const EFFECTS = [
  { value: 'shorter' as Effect, label: 'Krótszy okres' },
  { value: 'lower' as Effect, label: 'Niższa rata' },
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

const pct = (x: number) => `${quantity(x)}%`;

/** `Stałe 7,05% do 30 czerwca 2028, potem WIBOR 6M plus marża 2,1%` style rate of a loan. */
export function rateText(l: Loan): string {
  const index = `${l.indexName || 'wskaźnik'} plus marża ${pct(l.margin ?? 0)}`;
  if (l.rateType === 'periodic') return `Stałe ${pct(l.rate)} do ${day(l.fixedUntil!)}, potem ${index}`;
  if (l.rateType === 'variable') return `Zmienne: ${index}`;
  return `Stałe ${pct(l.rate)}`;
}

/** Percentage points between the loan's rate and another one; positive when the loan's is higher. */
export function rateGap(loanRate: number, other: number): number {
  return Math.round((loanRate - other) * 100) / 100;
}

/** `12 lat i 3 miesiące` style length of a number of months. */
export function span(months: number): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts = [
    y ? plural(y, 'rok', 'lata', 'lat') : '',
    m ? plural(m, 'miesiąc', 'miesiące', 'miesięcy') : '',
  ].filter(Boolean);
  return parts.join(' i ') || plural(0, 'miesiąc', 'miesiące', 'miesięcy');
}

/** `Ania`, `wspólnie` or nothing said. */
export function payerText(l: Pick<Loan, 'payer' | 'payerName'>): string {
  if (l.payer === 'joint') return 'Wspólnie';
  return l.payerName ?? '';
}

/** The state of an installment in one word, with the colour of its pill. */
export const PAYMENT_STATES: Record<PaymentState, { label: string; kind: 'ok' | 'neutral' | 'err' }> = {
  paid: { label: 'Zeszła', kind: 'ok' },
  waiting: { label: 'Czeka', kind: 'neutral' },
  late: { label: 'Spóźniona', kind: 'err' },
};

/** `Rata za grudzień, pobrana 14 grudnia 2026` style detail beside the state. */
export function paymentText(p: Payment): string {
  const head = `Rata za ${monthName(p.due)}`;
  if (p.state === 'paid') return `${head}, pobrana ${day(p.tx!.date)}`;
  if (p.state === 'late')
    return `${head}, termin ${day(p.due)}; do ${day(addDays(p.due, 5))} jej nie było na wyciągu`;
  return `${head}, termin ${day(p.due)}`;
}

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

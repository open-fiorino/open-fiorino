import { type Bar, day, monthName, quantity } from '../../ui';
import { tr } from '../../core/i18n';

export type LoanKind = 'equal' | 'decreasing';
export type Effect = 'shorter' | 'lower';
export type RateType = 'fixed' | 'periodic' | 'variable';

export type DayCount = 'months' | '30/360' | 'act/365' | 'act/360';
/** Money the bank gave out, or will on that day. */
export interface Payout {
  date: string;
  amount: number;
}
export type CostKind =
  'commission' | 'life' | 'lowDeposit' | 'property' | 'job' | 'bridging' | 'valuation' | 'tranche' | 'other';
/** `added`: to the principal; the others are paid beside the installments. */
export type CostWay = 'added' | 'once' | 'monthly' | 'yearly';
export interface Cost {
  kind: CostKind;
  amount: number;
  way: CostWay;
  date: string;
  /** Last day of a cyclic cost; null: to the end of the loan. */
  until: string | null;
}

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
  signed: string | null;
  payouts: Payout[];
  costs: Cost[];
  dayCount: DayCount;
  workingDays: boolean;
  /** The installment written in the contract. */
  payment: number | null;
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
  canChange: boolean;
  /** The member may add the bank's history: the loan is shared or their own. */
  canUpload: boolean;
}

/** People, accounts and envelopes the loan form offers. */
export interface LoanChoices {
  people: { id: number; name: string }[];
  accounts: { id: number; name: string }[];
  envelopes: { id: number; name: string }[];
  /** Monthly averages of WIBOR 1M, 3M and 6M; empty when the server does not fetch them. */
  wibor: { months: number; rate: number; month: string }[];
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

/** A loan on the list; one shared by its balance only has nothing more than this. */
interface LoanGlance {
  id: number;
  name: string;
  bank: string;
  balance: number;
  payment: number;
  dueDate: string | null;
  canChange: boolean;
  canUpload: boolean;
}
export type LoanSummary =
  | (LoanGlance & { level: 'balance' })
  | (LoanGlance &
      Loan & { payment: number; level: 'full'; paidCount: number; leftCount: number; end: string | null });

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

/** Loans with installments left that the person sees in full: those a plan can cover. */
export const activeLoans = (loans: LoanSummary[]) =>
  loans.filter((l) => l.level === 'full' && l.leftCount > 0).length;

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
  costs: { added: number; beside: number };
  /** Installments of the bank's own list, kept with the loan. */
  history: BankRow[];
  /** Their transactions; null without a kept list or an account the person sees. */
  links: Links | null;
  withoutOverpayments: { totals: Totals; dates: string[]; balance: number[] } | null;
  /** The NBP reference rate since the loan was given out, from the oldest; none for a fixed rate. */
  reference: { since: string; rate: number }[];
  /** It moved on `since` and no rate of the loan was recorded after that. */
  unrecorded: { since: string; from: number; to: number } | null;
  /** The average rate of new home loans; null without a home value or once it is paid off. */
  average: MarketRate | null;
}

export interface Simulation {
  before: Totals & { payment: number | null };
  after: Totals & { payment: number | null };
  savedInterest: number;
  fewerMonths: number;
  fee: number;
  net: number;
}

/** The debt both ways and what each way earned so far, month by month. */
export interface Lines {
  dates: string[];
  before: number[];
  after: number[];
  overpay: number[];
  save: number[];
}

interface MarketRate {
  /** Percent a year, before tax. */
  rate: number;
  /** `YYYY-MM` it is for. */
  month: string;
  old: boolean;
}
export interface SavingRates {
  deposit: MarketRate | null;
  bond: MarketRate | null;
  /** What the home spends a month and keeps on its accounts; null when it is not known. */
  monthlySpending: number | null;
  savings: number | null;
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

/** `5,75%`, or `4% – 5,75%` when the reference rate moved within the period; empty before the first known one. */
export function referenceIn(list: LoanDetails['reference'], p: Pick<RatePeriod, 'from' | 'to'>): string {
  const first = list.findLast((r) => r.since <= p.from);
  const rates = [first, ...list.filter((r) => r.since > p.from && r.since <= p.to)].flatMap((r) =>
    r ? [r.rate] : [],
  );
  if (!rates.length) return '';
  const [low, high] = [Math.min(...rates), Math.max(...rates)];
  return low === high ? pct(low) : `${pct(low)} – ${pct(high)}`;
}

/** The months of WIBOR an index is for: 3 for `WIBOR 3M` or `wibor3m`; null for any other index. */
export function wiborMonths(name: string): number | null {
  const said = /^\s*wibor\s*-?\s*([136])\s*m\s*$/i.exec(name);
  return said ? Number(said[1]) : null;
}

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

/** Tax on interest in Poland. */
const TAX = 0.19;
const cents = (x: number) => Math.round(x * 100) / 100;
/** Percent a year left after tax. */
export const afterTax = (rate: number) => cents(rate * (1 - TAX));
/** What a deposit has to pay before tax to leave `rate`. */
export const beforeTax = (rate: number) => cents(rate / (1 - TAX));

/** `Ania`, `wspólnie` or nothing said. */
export function payerText(l: Pick<Loan, 'payer' | 'payerName'>): string {
  if (l.payer === 'joint') return tr('loans.together');
  return l.payerName ?? '';
}

/** `Ubezpieczenie na życie, doliczony do kredytu, 27 lutego 2026` beside the amount of a cost. */
export function costText(c: Cost): string {
  const label = (list: { value: string; label: string }[], v: string) =>
    list.find((x) => x.value === v)?.label ?? '';
  return [label(COST_KINDS, c.kind), label(COST_WAYS, c.way), day(c.date), c.until ? day(c.until) : '']
    .filter(Boolean)
    .join(', ');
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

/** The day here, as `YYYY-MM-DD`. */
export const today = () => new Date().toLocaleDateString('sv');

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(iso) + n * 86_400_000).toISOString().slice(0, 10);

export const COST_KINDS: { value: CostKind; label: string }[] = [
  { value: 'commission', label: tr('loans.costCommission') },
  { value: 'life', label: tr('loans.costLife') },
  { value: 'property', label: tr('loans.costProperty') },
  { value: 'job', label: tr('loans.costJob') },
  { value: 'lowDeposit', label: tr('loans.costLowDeposit') },
  { value: 'bridging', label: tr('loans.costBridging') },
  { value: 'valuation', label: tr('loans.costValuation') },
  { value: 'tranche', label: tr('loans.costTranche') },
  { value: 'other', label: tr('loans.costOther') },
];
export const COST_WAYS: { value: CostWay; label: string }[] = [
  { value: 'added', label: tr('loans.wayAdded') },
  { value: 'once', label: tr('loans.wayOnce') },
  { value: 'monthly', label: tr('loans.wayMonthly') },
  { value: 'yearly', label: tr('loans.wayYearly') },
];

export const DAY_COUNTS: { value: DayCount; label: string }[] = [
  { value: 'months', label: tr('loans.countMonths') },
  { value: '30/360', label: tr('loans.count30360') },
  { value: 'act/365', label: tr('loans.countAct365') },
  { value: 'act/360', label: tr('loans.countAct360') },
];

/** Same day `k` months later; the 31st becomes the last day of a shorter month. */
export function monthsLater(iso: string, k: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + k;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/**
 * How many monthly installments there are from the first day to the last one, both included. A last day moved by
 * a day off work counts as the nearest installment. Null without both days, 0 when the last comes first.
 */
export function installmentsBetween(first: string, last: string): number | null {
  if (!first || !last) return null;
  if (last < first) return 0;
  const months = (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12;
  const about = months + Number(last.slice(5, 7)) - Number(first.slice(5, 7));
  const off = (k: number) => Math.abs(Date.parse(monthsLater(first, k)) - Date.parse(last));
  return [about - 1, about, about + 1].filter((k) => k >= 0).sort((a, b) => off(a) - off(b))[0]! + 1;
}

export interface Links {
  linked: number;
  /** Installments a person has to pick the transaction for. */
  open: {
    date: string;
    payment: number;
    maybe: { id: number; date: string; amount: number; description: string }[];
  }[];
}

/** One installment as the bank has it, from its history or a pasted schedule. */
export interface BankRow {
  date: string;
  payment: number;
  principal?: number | null;
  /** Left to repay after it; null when the text does not say. */
  balance: number | null;
}

const NUMBER = /-?\d{1,3}(?:[ \u00a0.]\d{3})*,\d{2}|-?\d+[.,]\d{2}/g;
const amountIn = (s: string) =>
  Number(
    s
      .replace(/[ \u00a0]/g, '')
      .replace(/\.(?=\d{3})/g, '')
      .replace(',', '.'),
  );

/**
 * A schedule copied from a bank: every line with a day and an amount is an installment. The first amount is the
 * installment, the last of several what is left. Lines without a day are headings.
 */
export function readSchedule(text: string): BankRow[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(line);
    const dmy = iso ? null : /(\d{2})[.-](\d{2})[.-](\d{4})/.exec(line);
    const day = iso ?? dmy;
    if (!day) return [];
    const date = iso ? iso[0] : `${dmy![3]}-${dmy![2]}-${dmy![1]}`;
    const amounts = (line.slice(day.index + day[0].length).match(NUMBER) ?? []).map(amountIn);
    if (!amounts.length) return [];
    return [{ date, payment: amounts[0]!, balance: amounts.length > 1 ? amounts.at(-1)! : null }];
  });
}

export interface Compared {
  bank: BankRow;
  /** The installment of our schedule nearest to that day; null when there is none within ten days. */
  own: Installment | null;
  /** Bank minus ours, in zloty; zero within a grosz, as banks round tranches apart. */
  payment: number;
  balance: number;
}

/** The bank's installments beside ours. */
export function compareSchedules(bank: BankRow[], own: Installment[]): Compared[] {
  const day = 86_400_000;
  const off = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / day;
  const diff = (a: number, b: number) => {
    const d = Math.round((a - b) * 100) / 100;
    return Math.abs(d) <= 0.011 ? 0 : d;
  };
  return bank.map((b) => {
    const near = own.reduce<Installment | null>(
      (best, r) =>
        off(r.date, b.date) <= 10 && (!best || off(r.date, b.date) < off(best.date, b.date)) ? r : best,
      null,
    );
    return {
      bank: b,
      own: near,
      payment: near ? diff(b.payment, near.payment) : 0,
      balance: near && b.balance !== null ? diff(b.balance, near.balance) : 0,
    };
  });
}

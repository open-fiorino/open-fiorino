import { addDays, daysBetween } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';
import { addMonths } from '../loans/engine.js';

export const CYCLES = ['monthly', 'bimonthly', 'quarterly', 'yearly'] as const;
export type Cycle = (typeof CYCLES)[number];
export type BillKind = 'payment' | 'income';

/** Months between two charges of a cycle. */
const STEP: Record<Cycle, number> = { monthly: 1, bimonthly: 2, quarterly: 3, yearly: 12 };
/** Days between two charges that still fit a cycle, so a charge moved by a weekend keeps its series. */
const GAP: Record<Cycle, [number, number]> = {
  monthly: [24, 38],
  bimonthly: [52, 70],
  quarterly: [80, 100],
  yearly: [340, 390],
};

/** A payment becomes regular after this many similar charges. */
const MIN_CHARGES = 3;
/** Two charges of one series differ by at most this share of the larger one. */
export const AMOUNT_TOLERANCE = 0.35;
/** Below this share two amounts count as the same price. */
const SAME_PRICE = 0.01;
/** A charge this many days from a due date pays it. */
const MATCH_DAYS = 7;
/** At most this many other charges of the counterparty per gap of a series; more is everyday shopping. */
const MAX_OTHERS = 2;
/** Charges of one series are at least this many days apart; closer ones belong to another series. */
const MIN_GAP = 20;

/** How many charges a cycle makes in a year. */
const perYear = (c: Cycle) => 12 / STEP[c];
/** Average per month: a bill every 2 months counts half in each month. */
export const monthly = (amount: number, c: Cycle) =>
  fromGrosze(Math.round((grosze(amount) * perYear(c)) / 12));
export const yearly = (amount: number, c: Cycle) => fromGrosze(grosze(amount) * perYear(c));

/** The cycle of a gap between two charges, or null when it fits none. */
export function cycleOf(days: number): Cycle | null {
  return CYCLES.find((c) => days >= GAP[c][0] && days <= GAP[c][1]) ?? null;
}

const near = (a: number, b: number, share: number) =>
  Math.abs(grosze(a) - grosze(b)) <= Math.max(1, share * Math.max(Math.abs(grosze(a)), Math.abs(grosze(b))));
const similar = (a: number, b: number) => near(a, b, AMOUNT_TOLERANCE);
const samePrice = (a: number, b: number) => near(a, b, SAME_PRICE);

/** One bank transaction as the detection sees it. `amount` keeps its sign. */
export interface Tx {
  id: number;
  accountId: number;
  date: string;
  amount: number;
  /** Description and counterparty, lower case without Polish marks (`normalizeText`). */
  text: string;
  /** The telling words of the counterparty or description (`suggestPattern`). */
  key: string;
  /** Counterparty or description as written, for a name. */
  label: string;
  categoryId: number | null;
}

export interface Price {
  /** What the next charge is expected to be. */
  amount: number;
  /** The amounts vary, so `amount` is the average of the last three. */
  estimated: boolean;
  /** The price before the last charge, when the last charge changed a steady price. */
  previous: number | null;
}

/** The expected next amount from earlier charges, oldest first. */
export function priceOf(amounts: number[]): Price | null {
  const n = amounts.length;
  if (!n) return null;
  const last = amounts[n - 1];
  if (n >= 3 && samePrice(amounts[n - 3], amounts[n - 2]) && !samePrice(amounts[n - 2], last))
    return { amount: last, estimated: false, previous: amounts[n - 2] };
  const tail = amounts.slice(-3);
  if (tail.every((a) => samePrice(a, last))) return { amount: last, estimated: false, previous: null };
  return {
    amount: fromGrosze(Math.round(tail.reduce((s, a) => s + grosze(a), 0) / tail.length)),
    estimated: true,
    previous: null,
  };
}

export interface Series extends Price {
  accountId: number;
  kind: BillKind;
  pattern: string;
  name: string;
  cycle: Cycle;
  categoryId: number | null;
  /** The charges the series was found from, oldest first. */
  charges: { id: number; date: string; amount: number }[];
  last: string;
  next: string;
}

const kindOf = (amount: number): BillKind => (amount < 0 ? 'payment' : 'income');

/** Where `x` belongs in a list sorted from the lowest. */
function place(sorted: readonly number[], x: number): number {
  let [from, to] = [0, sorted.length];
  while (from < to) {
    const mid = (from + to) >> 1;
    if (sorted[mid]! < x) from = mid + 1;
    else to = mid;
  }
  return from;
}

/** Series that wait for their next charge, found by the amount of the last one without going through all of them. */
class Waiting {
  private readonly amounts: number[] = [];
  private readonly byAmount = new Map<number, number[]>();

  add(amount: number, chain: number): void {
    const same = this.byAmount.get(amount);
    if (same) return void same.splice(place(same, chain), 0, chain);
    this.amounts.splice(place(this.amounts, amount), 0, amount);
    this.byAmount.set(amount, [chain]);
  }

  /** Takes out the series with the closest similar amount, the oldest one of equally close. */
  take(amount: number): number | undefined {
    const at = place(this.amounts, amount);
    // The closest on each side: when it is not similar, none further on that side is.
    const near = [this.amounts[at - 1], this.amounts[at]].filter(
      (a) => a !== undefined && similar(a, amount),
    );
    let best: { amount: number; far: number; chain: number } | undefined;
    for (const a of near as number[]) {
      const found = { amount: a, far: Math.abs(a - amount), chain: this.byAmount.get(a)![0]! };
      if (!best || found.far < best.far || (found.far === best.far && found.chain < best.chain)) best = found;
    }
    if (!best) return undefined;
    const same = this.byAmount.get(best.amount)!;
    same.shift();
    if (!same.length) {
      this.byAmount.delete(best.amount);
      this.amounts.splice(place(this.amounts, best.amount), 1);
    }
    return best.chain;
  }
}

/**
 * Splits the charges of one counterparty, oldest first, into series: similar amounts, at least `MIN_GAP` days apart.
 * A shop visited every day starts thousands of them, so a charge looks only at the series with the closest amounts.
 */
export function chains(txs: Tx[]): Tx[][] {
  const out: Tx[][] = [];
  const waiting = new Waiting();
  /** Series by the date of their last charge; the ones before `ready` are far enough for the current one. */
  const queue: number[] = [];
  let ready = 0;
  for (const t of txs) {
    for (; ready < queue.length; ready++) {
      const chain = queue[ready]!;
      const last = out[chain]!.at(-1)!;
      if (daysBetween(last.date, t.date) < MIN_GAP) break;
      waiting.add(last.amount, chain);
    }
    const chain = waiting.take(t.amount) ?? out.push([]) - 1;
    out[chain]!.push(t);
    queue.push(chain);
  }
  return out;
}

/** The latest charges of a chain that keep one cycle, oldest first. */
function trailingRun(chain: Tx[]): { cycle: Cycle; run: Tx[] } | null {
  if (chain.length < 2) return null;
  const cycle = cycleOf(daysBetween(chain[chain.length - 2].date, chain[chain.length - 1].date));
  if (!cycle) return null;
  let i = chain.length - 2;
  while (i > 0 && cycleOf(daysBetween(chain[i - 1].date, chain[i].date)) === cycle) i--;
  return { cycle, run: chain.slice(i) };
}

/**
 * A series has ended when the statement goes on past its next charge by more than a third of its cycle
 * without one. `statementEnd`: the newest transaction of the account.
 */
export const ended = (last: string, cycle: Cycle, statementEnd: string) =>
  daysBetween(addMonths(last, STEP[cycle]), statementEnd) > Math.round((STEP[cycle] * 30) / 3);

/** How many of the charges, sorted by date, come before `date`, or also on it. */
function countUntil(sorted: Tx[], date: string, also: boolean): number {
  let [from, to] = [0, sorted.length];
  while (from < to) {
    const mid = (from + to) >> 1;
    const d = sorted[mid]!.date;
    if (d < date || (also && d === date)) from = mid + 1;
    else to = mid;
  }
  return from;
}

/**
 * Regular payments and incomes found in transactions: per account and counterparty, at least
 * `MIN_CHARGES` similar amounts in one cycle, still going where the statement ends. `loanTxs`, the
 * transactions that paid a loan installment, stay out, as the loan already brings them.
 */
export function detect(txs: Tx[], loanTxs: ReadonlySet<number>): Series[] {
  const groups = new Map<string, Tx[]>();
  const ends = new Map<number, string>();
  for (const t of txs) {
    if (t.date > (ends.get(t.accountId) ?? '')) ends.set(t.accountId, t.date);
    if (!t.key || t.amount === 0 || loanTxs.has(t.id)) continue;
    const k = `${t.accountId}|${kindOf(t.amount)}|${t.key}`;
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  const out: Series[] = [];
  for (const group of groups.values()) {
    group.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
    for (const chain of chains(group)) {
      const found = trailingRun(chain);
      if (!found || found.run.length < MIN_CHARGES) continue;
      const { cycle, run } = found;
      const first = run[0].date;
      const last = run[run.length - 1];
      const others = countUntil(group, last.date, true) - countUntil(group, first, false) - run.length;
      if (others > MAX_OTHERS * (run.length - 1) || ended(last.date, cycle, ends.get(last.accountId)!))
        continue;
      const price = priceOf(run.map((t) => Math.abs(t.amount)))!;
      out.push({
        ...price,
        accountId: last.accountId,
        kind: kindOf(last.amount),
        pattern: last.key,
        name: last.label.trim().slice(0, 60) || last.key,
        cycle,
        categoryId: last.categoryId,
        charges: run.map((t) => ({ id: t.id, date: t.date, amount: t.amount })),
        last: last.date,
        next: addMonths(last.date, STEP[cycle]),
      });
    }
  }
  return out.sort((a, b) => a.next.localeCompare(b.next) || a.name.localeCompare(b.name));
}

export interface Bill {
  id: number;
  accountId: number | null;
  kind: BillKind;
  pattern: string;
  amount: number;
  cycle: Cycle;
  /** A due date: the last charge when found in transactions, the first payment when added by hand. */
  anchor: string;
}

/** Whether a transaction could be a charge of the bill: its account, direction, words and a similar amount. */
export function claims(bill: Omit<Bill, 'id' | 'cycle' | 'anchor'>, t: Tx): boolean {
  return (
    (bill.accountId === null || bill.accountId === t.accountId) &&
    kindOf(t.amount) === bill.kind &&
    ` ${t.text} `.includes(` ${bill.pattern} `) &&
    similar(bill.amount, Math.abs(t.amount))
  );
}

const dayGap = (a: string, b: string) => {
  const d = Math.abs(Number(a.slice(8)) - Number(b.slice(8)));
  return Math.min(d, 31 - d);
};

/**
 * Charges of each bill, every transaction to at most one bill: the closest amount, then the closest
 * day of the month, so two subscriptions of one company keep their own charges.
 */
export function assign(bills: Bill[], txs: Tx[]): Map<number, Tx[]> {
  const out = new Map<number, Tx[]>(bills.map((b) => [b.id, []]));
  for (const t of [...txs].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)) {
    let best: Bill | null = null;
    for (const b of bills) {
      if (!claims(b, t)) continue;
      const better =
        !best ||
        Math.abs(b.amount - Math.abs(t.amount)) < Math.abs(best.amount - Math.abs(t.amount)) ||
        (Math.abs(b.amount - Math.abs(t.amount)) === Math.abs(best.amount - Math.abs(t.amount)) &&
          dayGap(b.anchor, t.date) < dayGap(best.anchor, t.date));
      if (better) best = b;
    }
    if (best) out.get(best.id)!.push(t);
  }
  return out;
}

export interface BillState extends Price {
  /** Due dates after `day` up to `to`, not paid yet. */
  due: string[];
  next: string;
  lastCharge: string | null;
  /** A due date the statement already covers, without a charge: the payment may have ended. */
  missed: string | null;
}

/**
 * Where a bill stands on `day`. Due dates follow the last charge, so a charge a few days early or late
 * pays its due date and the next one moves with it. `statementEnd`: the newest transaction of its account.
 */
export function billState(
  bill: Bill,
  charges: Tx[],
  day: string,
  to: string,
  statementEnd: string | null,
): BillState {
  const lastCharge = charges.length ? charges[charges.length - 1].date : null;
  const fromCharge = lastCharge !== null && lastCharge >= addDays(bill.anchor, -MATCH_DAYS);
  const base = fromCharge ? lastCharge : bill.anchor;
  const dates: string[] = [];
  for (let k = fromCharge ? 1 : 0; ; k++) {
    const d = addMonths(base, k * STEP[bill.cycle]);
    if (d > to) break;
    dates.push(d);
  }
  const due = dates.filter((d) => d > day);
  const next = due[0] ?? addMonths(base, (dates.length + (fromCharge ? 1 : 0)) * STEP[bill.cycle]);
  const missed =
    dates.find((d) => d <= day && statementEnd !== null && addDays(d, MATCH_DAYS) <= statementEnd) ?? null;
  const price = priceOf(charges.map((t) => Math.abs(t.amount))) ?? {
    amount: bill.amount,
    estimated: false,
    previous: null,
  };
  return { ...price, due, next, lastCharge, missed };
}

export interface Planned {
  date: string;
  envelopeId: number;
  amount: number;
}
export interface EnvelopeLeft {
  id: number;
  name: string;
  /** `YYYY-MM` */
  month: string;
  left: number;
}
export interface Shortfall {
  envelopeId: number;
  name: string;
  /** The first payment the envelope cannot cover. */
  date: string;
  /** What all the coming payments of the month lack. */
  short: number;
}

/** Envelopes whose plan left in a month does not cover the payments still coming in it. */
export function shortfalls(planned: Planned[], envelopes: EnvelopeLeft[]): Shortfall[] {
  const out: Shortfall[] = [];
  for (const e of envelopes) {
    const items = planned
      .filter((p) => p.envelopeId === e.id && p.date.slice(0, 7) === e.month)
      .sort((a, b) => a.date.localeCompare(b.date));
    let sum = 0;
    let first: string | null = null;
    for (const p of items) {
      sum += grosze(p.amount);
      if (first === null && sum > grosze(e.left)) first = p.date;
    }
    if (first)
      out.push({ envelopeId: e.id, name: e.name, date: first, short: fromGrosze(sum - grosze(e.left)) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface ForecastDay {
  date: string;
  /** With the known payments and incomes only. */
  planned: number;
  /** Also with the usual everyday spending. */
  likely: number;
}

/** Balance of the accounts at the end of each day, from the day before `from`. `moves` are signed, in PLN. */
export function forecast(
  start: number,
  everyday: number,
  from: string,
  days: number,
  moves: { date: string; amount: number }[],
): ForecastDay[] {
  const byDay = new Map<string, number>();
  for (const m of moves) byDay.set(m.date, (byDay.get(m.date) ?? 0) + grosze(m.amount));
  let planned = grosze(start);
  const out: ForecastDay[] = [{ date: addDays(from, -1), planned: start, likely: start }];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    planned += byDay.get(date) ?? 0;
    out.push({
      date,
      planned: fromGrosze(planned),
      likely: fromGrosze(planned - Math.round(grosze(everyday) * (i + 1))),
    });
  }
  return out;
}

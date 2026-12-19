import { monthEnd } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';

export const GROUPS = ['fixed', 'daily', 'seasonal'] as const;
export type Group = (typeof GROUPS)[number];

const PLN = new Intl.NumberFormat('pl-PL', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: 'always',
});

/** `2026-12` -> `2026-11`. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

/** First and last day of a `YYYY-MM` month. */
export function monthRange(month: string): { from: string; to: string } {
  return { from: `${month}-01`, to: monthEnd(Number(month.slice(0, 4)), Number(month.slice(5, 7))) };
}

export interface EnvelopeInput {
  id: number;
  plan: number;
  spent: number;
}

export interface EnvelopeState extends EnvelopeInput {
  left: number;
  over: boolean;
}

export interface MonthSummary {
  plan: number;
  spent: number;
  left: number;
  unassigned: number;
  /** Purchases other people hid from the member, outside every envelope. */
  personal: number;
  expenses: number;
  over: number;
}

/** Left per envelope and the month's totals; `unassigned` is spending outside every envelope, `personal` hidden from the member. */
export function summarize(
  envelopes: EnvelopeInput[],
  unassigned: number,
  personal = 0,
): { envelopes: EnvelopeState[]; totals: MonthSummary } {
  const states = envelopes.map((e) => {
    const left = fromGrosze(grosze(e.plan) - grosze(e.spent));
    return { ...e, left, over: left < 0 };
  });
  const plan = states.reduce((s, e) => s + grosze(e.plan), 0);
  const spent = states.reduce((s, e) => s + grosze(e.spent), 0);
  return {
    envelopes: states,
    totals: {
      plan: fromGrosze(plan),
      spent: fromGrosze(spent),
      left: fromGrosze(plan - spent),
      unassigned: fromGrosze(grosze(unassigned)),
      personal: fromGrosze(grosze(personal)),
      expenses: fromGrosze(spent + grosze(unassigned) + grosze(personal)),
      over: states.filter((e) => e.over).length,
    },
  };
}

/**
 * Plan moved from one envelope to another. The source can give only what it still has left,
 * so the total plan stays the same and no envelope goes below zero.
 */
export function movePlan(
  from: EnvelopeInput,
  to: EnvelopeInput,
  amount: number,
  limit: 'left' | 'plan' = 'left',
): { from: number; to: number } | { error: string } {
  if (from.id === to.id) return { error: 'Wybierz inną kopertę.' };
  const a = grosze(amount);
  if (a <= 0) return { error: 'Podaj kwotę większą od zera.' };
  if (limit === 'plan') {
    if (a > grosze(from.plan))
      return { error: 'Tego ruchu nie da się już cofnąć: plan koperty się zmienił.' };
  } else {
    const free = grosze(from.plan) - grosze(from.spent);
    if (a > free) {
      return free > 0
        ? { error: `W tej kopercie zostało tylko ${PLN.format(free / 100)} zł.` }
        : { error: 'W tej kopercie nic nie zostało.' };
    }
  }
  return { from: fromGrosze(grosze(from.plan) - a), to: fromGrosze(grosze(to.plan) + a) };
}

export interface Shift {
  id: number;
  amount: number;
}

/**
 * What the Buffer gives: each wanted amount in order, until the Buffer is empty.
 * The Buffer never goes below zero, so the last one may get less than it needs.
 */
export function cover(wanted: Shift[], free: number): Shift[] {
  let rest = Math.max(0, grosze(free));
  const out: Shift[] = [];
  for (const w of wanted) {
    const a = Math.min(grosze(w.amount), rest);
    if (a <= 0) continue;
    out.push({ id: w.id, amount: fromGrosze(a) });
    rest -= a;
  }
  return out;
}

/** Overspend per envelope over plan, as `cover` wants it. */
export const overspend = (envelopes: EnvelopeState[]): Shift[] =>
  envelopes.filter((e) => e.over).map((e) => ({ id: e.id, amount: -e.left }));

export interface PlanRow {
  id: number;
  plan: number;
  /** The part of the plan that came from earlier months. */
  carried: number;
}

/**
 * Income of the month not given to any envelope yet: income minus what this month's plans took from it.
 * Money carried from earlier months is not this month's income, so it does not count.
 */
export function unplanned(income: number, plans: PlanRow[]): number {
  const taken = plans.reduce((s, p) => s + grosze(p.plan) - grosze(p.carried), 0);
  return fromGrosze(grosze(income) - taken);
}

/** Income without an envelope split between envelopes: the plans grow, and no more than is free. */
export function distribute(
  free: number,
  items: Shift[],
): { total: number; left: number } | { error: string } {
  const amounts = items.map((i) => grosze(i.amount));
  if (amounts.some((a) => a < 0)) return { error: 'Kwota nie może być ujemna.' };
  const total = amounts.reduce((s, a) => s + a, 0);
  if (total <= 0) return { error: 'Wpisz kwotę przy co najmniej jednej kopercie.' };
  if (total > grosze(free)) {
    return grosze(free) > 0
      ? { error: `Bez koperty jest tylko ${PLN.format(free)} zł.` }
      : { error: 'Wszystkie wpływy są już w kopertach.' };
  }
  return { total: fromGrosze(total), left: fromGrosze(grosze(free) - total) };
}

export type Rest = 'buffer' | 'keep';

/**
 * The next month's plan: the plans as given, and what is left in each envelope either stays in it
 * or goes to the Buffer. The Buffer carries over whole. Nothing over plan carries over.
 */
export function nextMonth(
  envelopes: (EnvelopeState & { next: number })[],
  buffer: { id: number; left: number } | null,
  rest: Rest,
): { id: number; amount: number; carried: number }[] {
  const leftover = (e: EnvelopeState) => Math.max(0, grosze(e.left));
  const toBuffer = rest === 'buffer' && buffer;
  const rows = envelopes.map((e) => {
    const carried = toBuffer ? 0 : leftover(e);
    return { id: e.id, amount: fromGrosze(grosze(e.next) + carried), carried: fromGrosze(carried) };
  });
  if (buffer) {
    const carried =
      Math.max(0, grosze(buffer.left)) + (toBuffer ? envelopes.reduce((s, e) => s + leftover(e), 0) : 0);
    rows.push({ id: buffer.id, amount: fromGrosze(carried), carried: fromGrosze(carried) });
  }
  return rows;
}

/** One envelope's row in a month: what is planned and the part carried from earlier months. */
export interface MonthRow {
  amount: number;
  carried: number;
}

/** What "Plan na …" changed in one envelope; `before` null: the month had no row. */
export interface PlanChange {
  id: number;
  before: MonthRow | null;
  after: MonthRow;
}

const samePlan = (a: MonthRow | null | undefined, b: MonthRow) =>
  !!a && grosze(a.amount) === grosze(b.amount) && grosze(a.carried) === grosze(b.carried);

/**
 * "Cofnij" after "Plan na …": the rows as they were, or the envelopes changed since then.
 * Any change since then wins, so nothing is put back at all.
 */
export function undoNext(
  changes: PlanChange[],
  now: Map<number, MonthRow>,
): { changed: number[] } | { restore: { id: number; row: MonthRow | null }[] } {
  const changed = changes.filter((c) => !samePlan(now.get(c.id), c.after)).map((c) => c.id);
  if (changed.length) return { changed };
  return { restore: changes.map((c) => ({ id: c.id, row: c.before })) };
}

const FIXED = ['mieszkanie', 'rachunki', 'subskrypcje', 'czynsz', 'kredyt', 'ubezpieczenie', 'media'];
const SEASONAL = ['prezenty', 'ubrania', 'wakacje', 'ferie', 'urlop', 'święta'];

/** A first guess of the group from a category name. */
export function guessGroup(name: string): Group {
  const n = name.toLowerCase();
  if (FIXED.some((w) => n.includes(w))) return 'fixed';
  if (SEASONAL.some((w) => n.includes(w))) return 'seasonal';
  return 'daily';
}

export interface Proposal {
  categoryId: number;
  name: string;
  group: Group;
  average: number;
  plan: number;
}

/**
 * Starting envelopes: one per category with spending in the given months,
 * planned at the monthly average rounded up to 10 zł. Biggest first.
 */
export function propose(
  spending: { categoryId: number; name: string; spent: number }[],
  months: number,
): Proposal[] {
  return spending
    .filter((s) => s.spent > 0)
    .map((s) => {
      const average = Math.round(grosze(s.spent) / months) / 100;
      return {
        categoryId: s.categoryId,
        name: s.name,
        group: guessGroup(s.name),
        average,
        plan: Math.ceil(average / 10) * 10,
      };
    })
    .sort((a, b) => b.average - a.average || a.name.localeCompare(b.name));
}

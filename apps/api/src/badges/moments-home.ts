import { addMonths } from '../common/dates.js';
import { FOR_CHILDREN, LIMITS } from './catalogue.js';
import { type Earned, levels, once } from './engine.js';
import { inARow, lastDay, monthOf } from './months.js';
import { type CushionFacts, usualSpending } from './rules.js';

/** Moments of the home and of one person outside investing. Pure: no database, no clock. What is not known is not guessed. */

export interface Moved {
  date: string;
  /** Below zero: taken out. */
  amount: number;
  /** Who did it, when known. */
  by: number | null;
}
export interface Jar {
  made: string;
  target: number;
  initial: number;
  moves: Moved[];
}

/** What is known of the whole home, only from what every adult in it sees in full. */
export interface HomeFacts extends CushionFacts {
  today: string;
  /** People who live there now with the day they came. */
  people: { id: number; since: string }[];
  /** Whether each month with a plan ended with no envelope over it. */
  plans: { month: string; kept: boolean }[];
  jars: Jar[];
  /** Money in banks and in investments at the end of each month; `bank` null when some balance is not known. */
  wealth: { month: string; day: string; bank: number | null; invested: number }[];
  /** Balances of loans on the same days. */
  debts: Record<string, number>;
}

const firstOf = (days: (string | null | undefined)[]) =>
  days.filter((d): d is string => !!d).sort()[0] ?? null;
/** The day the `n`-th different person or thing came. */
function nth(items: { who: number; on: string }[], n: number): string | null {
  const seen = new Set<number>();
  for (const i of items.toSorted((a, b) => a.on.localeCompare(b.on))) {
    seen.add(i.who);
    if (seen.size === n) return i.on;
  }
  return null;
}

/** Balance of a jar after each move, oldest first. */
function balances(jar: Jar) {
  let left = jar.initial;
  return jar.moves
    .toSorted((a, b) => a.date.localeCompare(b.date))
    .map((m) => ({ ...m, left: (left = Math.round((left + m.amount) * 100) / 100) }));
}

export function homeMoments(f: HomeFacts): Earned[] {
  const { months, wealth } = f;
  const kept = f.plans.filter((p) => p.kept && p.month < monthOf(f.today));
  const total = (w: (typeof wealth)[number]) => (w.bank === null ? null : w.bank + w.invested);
  const reached = (min: number) => wealth.find((w) => (total(w) ?? -1) >= min)?.day;

  return [
    ...levels(
      'withinPlan',
      LIMITS.monthsWithinPlan.map((n) => kept[n - 1] && lastDay(kept[n - 1]!.month)),
    ),
    ...once(
      'betterTogether',
      nth(
        f.people.map((p) => ({ who: p.id, on: p.since })),
        2,
      ),
    ),
    ...once(
      'sharedGoal',
      firstOf(
        f.jars.map((j) =>
          nth(
            j.moves.flatMap((m) => (m.by !== null && m.amount > 0 ? [{ who: m.by, on: m.date }] : [])),
            2,
          ),
        ),
      ),
    ),
    ...once(
      'planKept',
      endOf(
        inARow(
          kept.map((p) => p.month),
          LIMITS.planMonths,
          () => true,
        ),
      ),
    ),

    ...once('tenThousand', reached(LIMITS.wealth.tenThousand)),
    ...once('hundredThousand', reached(LIMITS.wealth.hundredThousand)),
    ...once('million', reached(LIMITS.wealth.million)),
    ...once(
      'yearOfFreedom',
      wealth.find((w) => {
        const usual = usualSpending(months, w.month);
        return usual !== null && (total(w) ?? -1) >= 12 * usual;
      })?.day,
    ),
    ...once(
      'aboveDebts',
      wealth.find((w) => (f.debts[w.day] ?? 0) > 0 && (total(w) ?? -1) > f.debts[w.day]!)?.day,
    ),

    ...once('calmDecember', endOf(kept.find((p) => p.month.endsWith('-12'))?.month)),
    ...once(
      'halfSaved',
      endOf(
        months.find((m) => m.income > 0 && (m.income - m.expenses) / m.income >= LIMITS.halfSaved)?.month,
      ),
    ),
    ...once('goalMet', firstOf(f.jars.map(spent))),
  ];
}

const endOf = (month: string | null | undefined) => (month ? lastDay(month) : null);

/** The day a jar that had reached its goal was emptied for it. */
function spent(jar: Jar): string | null {
  let full = jar.initial >= jar.target;
  for (const m of balances(jar)) {
    if (full && m.amount < 0 && m.left <= jar.target * 0.1) return m.date;
    if (m.left >= jar.target) full = true;
  }
  return null;
}

/** What is known of one person outside investing; money only from accounts they own. */
export interface PersonFacts {
  today: string;
  child: boolean;
  since: string;
  /** Jars made for them, with the first money put in. */
  jars: { firstDeposit: string | null }[];
  /** Money they put into jars and to a broker. */
  setAside: { date: string; amount: number }[];
}

export function personMoments(f: PersonFacts): Earned[] {
  const all: Earned[] = [
    ...once('childsJar', f.child ? firstOf(f.jars.map((j) => j.firstDeposit)) : null),
    ...once('christmasGift', firstOf(f.setAside.map((s) => (/-12-2[456]$/.test(s.date) ? s.date : null)))),
    ...once('anniversary', addMonths(f.since, 12) <= f.today ? addMonths(f.since, 12) : null),
  ];
  return f.child ? all.filter((e) => (FOR_CHILDREN as string[]).includes(e.badge)) : all;
}

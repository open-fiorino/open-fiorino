import { addDays, addMonths, daysBetween } from '../common/dates.js';
import { FOR_CHILDREN, LIMITS } from './catalogue.js';
import { type Earned, levels, once } from './engine.js';
import { inARow, lastDay, monthOf } from './months.js';

/** Beginnings, the home, habits, saving and wealth. Pure: no database, no clock. What is not known is not guessed. */

export interface MonthMoney {
  month: string;
  income: number;
  expenses: number;
  /** Expenses without a category, and all of them. */
  loose: number;
  count: number;
}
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
export interface HomeFacts {
  today: string;
  /** People who live there now with the day they came. */
  people: { id: number; since: string; child: boolean; badges: number }[];
  /** The first day each pillar that is on has data; null: none yet. */
  pillars: (string | null)[];
  accounts: { owner: number | null; since: string }[];
  /** Full months, oldest first. */
  months: MonthMoney[];
  /** Whether each month with a plan ended with no envelope over it. */
  plans: { month: string; kept: boolean }[];
  firstPlan: string | null;
  /** Months with transactions from a file. */
  fresh: string[];
  jars: Jar[];
  /** Days without spending outside regular payments, in the days covered by files. */
  quiet: string[];
  /** Regular payments that stopped coming, with the day the first one was missed. */
  ended: string[];
  /** Money in banks and in investments at the end of each month; null when some balance is not known. */
  wealth: { month: string; day: string; bank: number | null; invested: number }[];
  /** Balances of loans on the same days. */
  debts: Record<string, number>;
  /** Who opened the summary of a month, with the day. */
  summaries: { month: string; by: number; on: string }[];
  copied: string | null;
  /** People with an IKE or an IKZE every adult sees, with its day. */
  retirement: { owner: number; since: string }[];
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

/** Usual spending of a month out of the full ones up to `month`, at most twelve; null when too few are known. */
export function usualSpending(months: MonthMoney[], month: string): number | null {
  const known = months.filter((m) => m.month <= month && m.expenses > 0).slice(-12);
  if (known.length < LIMITS.monthsToKnowSpending) return null;
  return known.reduce((s, m) => s + m.expenses, 0) / known.length;
}

/** Balance of a jar after each move, oldest first. */
function balances(jar: Jar) {
  let left = jar.initial;
  return jar.moves
    .toSorted((a, b) => a.date.localeCompare(b.date))
    .map((m) => ({ ...m, left: (left = Math.round((left + m.amount) * 100) / 100) }));
}

export function homeBadges(f: HomeFacts): Earned[] {
  const { months, wealth } = f;
  const adults = f.people.filter((p) => !p.child);
  const people = f.people.map((p) => ({ who: p.id, on: p.since }));
  const kept = f.plans.filter((p) => p.kept && p.month < monthOf(f.today));
  const total = (w: (typeof wealth)[number]) => (w.bank === null ? null : w.bank + w.invested);
  const reached = (min: number) => wealth.find((w) => (total(w) ?? -1) >= min)?.day;
  const saved = jarsTogether(f.jars);

  return [
    ...levels(
      'cushion',
      LIMITS.cushionMonths.map(
        (n) =>
          wealth.find((w) => {
            const usual = usualSpending(months, w.month);
            return usual !== null && w.bank !== null && w.bank >= n * usual;
          })?.day,
      ),
    ),
    ...levels(
      'setAside',
      LIMITS.setAside.map((min) => saved.find((s) => s.left >= min)?.date),
    ),
    ...levels(
      'withinPlan',
      LIMITS.monthsWithinPlan.map((n) => kept[n - 1] && lastDay(kept[n - 1]!.month)),
    ),

    ...once(
      'complete',
      f.pillars.length && f.pillars.every(Boolean)
        ? f.pillars.toSorted((a, b) => a!.localeCompare(b!)).at(-1)
        : null,
    ),
    ...once('betterTogether', nth(people, 2)),
    ...once('fullHouse', nth(people, LIMITS.people)),
    ...once(
      'sharedAccount',
      adults.length > 1 ? firstOf(f.accounts.map((a) => (a.owner === null && a.since) || null)) : null,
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
      'everyoneOwn',
      adults.length > 1 && f.accounts.length && f.accounts.every((a) => a.owner !== null)
        ? f.accounts
            .map((a) => a.since)
            .sort()
            .at(-1)
        : null,
    ),
    ...once(
      'familyMeeting',
      firstOf(
        [...new Set(f.summaries.map((s) => s.month))].map((month) =>
          nth(
            f.summaries.filter((s) => s.month === month).map((s) => ({ who: s.by, on: s.on })),
            2,
          ),
        ),
      ),
    ),
    ...once('team', f.people.length > 1 && f.people.every((p) => p.badges > 0) ? f.today : null),
    ...once(
      'sharedFuture',
      nth(
        f.retirement.map((r) => ({ who: r.owner, on: r.since })),
        2,
      ),
    ),

    ...once('monthPlan', f.firstPlan),
    ...once('backup', f.copied),
    ...once(
      'freshData',
      endOf(
        inARow(
          f.fresh.filter((m) => m < monthOf(f.today)),
          LIMITS.freshMonths,
          () => true,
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

    ...once('subscriptionEnded', firstOf(f.ended)),
    ...once('weekWithoutSpending', quietWeek(f.quiet)),
    ...once('allSorted', endOf(months.find((m) => m.count >= 10 && m.loose === 0)?.month)),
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

/** All jars as one, move by move. */
function jarsTogether(jars: Jar[]) {
  const moves = jars.flatMap((j) => [{ date: j.made, amount: j.initial, by: null }, ...j.moves]);
  return balances({ made: '', target: 0, initial: 0, moves });
}

/** The day a jar that had reached its goal was emptied for it. */
function spent(jar: Jar): string | null {
  let full = jar.initial >= jar.target;
  for (const m of balances(jar)) {
    if (full && m.amount < 0 && m.left <= jar.target * 0.1) return m.date;
    if (m.left >= jar.target) full = true;
  }
  return null;
}

function quietWeek(days: string[]): string | null {
  let run = 0;
  let before = '';
  for (const d of days.toSorted()) {
    run = before && daysBetween(before, d) === 1 ? run + 1 : 1;
    before = d;
    if (run === LIMITS.quietDays) return d;
  }
  return null;
}

/** What is known of one person outside investing; money only from accounts they own. */
export interface PersonFacts {
  today: string;
  child: boolean;
  since: string;
  /** The first file with something of an account of theirs. */
  firstFile: string | null;
  /** Days on which people they invited had their first data. */
  invited: string[];
  secondStep: string | null;
  yearReview: string | null;
  /** Jars made by them or for them. */
  jars: { made: string; mine: boolean; dated: boolean; firstDeposit: string | null }[];
  /** Money they put into jars and to a broker. */
  setAside: { date: string; amount: number }[];
  /** Money moved from one own account to another. */
  transfers: { date: string; amount: number }[];
  incomes: { date: string; amount: number }[];
  /** Balances now, in zloty, and what the fund guarantees in one bank; null: not known. */
  balances: { bank: string; balance: number | null; on: string }[];
  guarantee: number | null;
}

export function personBadges(f: PersonFacts): Earned[] {
  const dated = f.jars.filter((j) => j.dated);
  const all: Earned[] = [
    ...once('firstStep', f.firstFile),
    ...once('goodAdvice', firstOf(f.invited)),
    ...once('childsJar', f.child ? firstOf(f.jars.map((j) => (j.mine ? j.firstDeposit : null))) : null),
    ...once('goalWithDate', firstOf(dated.map((j) => j.made))),
    ...once('yearReview', f.yearReview),
    ...once('safeSignIn', f.secondStep),
    ...once('saveFirst', savedFirst(f)),
    ...once('withinGuarantee', withinGuarantee(f)),
    ...once('christmasGift', firstOf(f.setAside.map((s) => (/-12-2[456]$/.test(s.date) ? s.date : null)))),
    ...once(
      'perfectZero',
      firstOf(f.balances.map((b) => (b.balance && b.balance > 0 && b.balance % 1000 === 0 ? b.on : null))),
    ),
    ...once('anniversary', addMonths(f.since, 12) <= f.today ? addMonths(f.since, 12) : null),
  ];
  return f.child ? all.filter((e) => FOR_CHILDREN.includes(e.badge)) : all;
}

/** Money put aside within days of the pay: the largest income of its month. */
function savedFirst({ incomes, setAside, transfers }: PersonFacts): string | null {
  const pay = new Map<string, { date: string; amount: number }>();
  for (const i of incomes) {
    const m = monthOf(i.date);
    if (i.amount > (pay.get(m)?.amount ?? 0)) pay.set(m, i);
  }
  const days = [...pay.values()].map(
    (p) =>
      [...setAside, ...transfers].find(
        (s) => s.date >= p.date && s.date <= addDays(p.date, LIMITS.daysToSaveFirst),
      )?.date,
  );
  return firstOf(days);
}

function withinGuarantee({ balances: all, guarantee, today }: PersonFacts): string | null {
  if (guarantee === null || !all.length || all.some((b) => b.balance === null)) return null;
  const banks = new Map<string, number>();
  for (const b of all) banks.set(b.bank, (banks.get(b.bank) ?? 0) + b.balance!);
  const sums = [...banks.values()];
  return sums.some((s) => s > 0) && sums.every((s) => s <= guarantee) ? today : null;
}

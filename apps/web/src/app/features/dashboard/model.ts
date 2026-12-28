import type { DashboardLayout, FeatureId } from '../../core/features';
import type { DueReminder } from '../../core/reminders';
import {
  day,
  dayOfMonth,
  type IconName,
  inMonthNamed,
  longMonth,
  money,
  monthsOf,
  type PictureOf,
  percent,
  plural,
} from '../../ui';
import { type NewsRow, RULE_PLACES, RULES, type RuleState, stateText } from '../badges/model';
import type { Budget, JarTotals, PayFirst, SplitTotals, Week52 } from '../savings/model';
import type { CategoryLook } from '../transactions/look';
import { tr } from '../../core/i18n';

/** The change of this month (null when it is not known) and amounts at the ends of twelve months. */
interface Trend {
  change: number | null;
  line: number[];
}

export interface Tile {
  id: number;
  name: string;
  color: number;
  icon: IconName;
  /** All it had this month. */
  amount: number;
  left: number;
  over: boolean;
}

export interface Dashboard {
  day: string;
  budget: {
    month: string;
    /** The home uses envelopes. */
    started: boolean;
    /** Money to distribute; null for a child. */
    pool: number | null;
    envelopes: Tile[];
    amount: number;
    spent: number;
    /** Spending of the month without a known NBP rate, left out of `spent`. */
    noRate: number;
    /** Possible duplicates of the month, left out of `spent`. */
    duplicates: number;
    left: number;
    perDay: number;
    state: 'ok' | 'fast' | 'over';
    /** Everyday spending added up from the 1st to today. */
    days: number[];
    /** The whole month before, only without envelopes. */
    previous: number[] | null;
  };
  methods: {
    budget: Budget;
    ratio: { needs: number; wants: number };
    addOns: { jars: boolean; payFirst: boolean; week52: boolean };
    split: SplitTotals | null;
    jars: JarTotals | null;
    payFirst: (PayFirst & { percent: number; month: string }) | null;
    week52: Week52 | null;
  };
  ahead: {
    next: {
      name: string;
      date: string;
      amount: number;
      estimated: boolean;
      billId: number | null;
      loanId: number | null;
    }[];
    /** The day of the next known income. */
    income: string | null;
    /** What leaves before it, or to the end of the month. */
    amount: number;
  };
  accounts: Trend & { count: number; known: number; balance: number; skipped: number };
  investments:
    | (Trend & {
        value: number;
        syncing: boolean;
        /** The last session of all shares; null when it is not known. */
        session: { date: string; change: number; pct: number | null } | null;
        /** The whole result and its share of own money; null when it is not known. */
        result: { amount: number; share: number | null } | null;
      })
    | null;
  loans: (Trend & { count: number; balance: number }) | null;
  recent: {
    id: number;
    date: string;
    amount: number;
    description: string;
    counterparty: string;
    category: string | null;
    look: CategoryLook | null;
    splits: { category: string }[];
    account: string;
    currency: string;
    pln: number | null;
    transfer: boolean;
    transferAccount: string | null;
  }[];
  todo: {
    uncategorized: number;
    noEnvelope: number;
    noPrices: string[];
  };
}

/** Whole zloty, the way the dashboard speaks: what is left is rounded down, the rest to the nearest. */
export const whole = (x: number) => money(Math.round(x), { digits: 0 });
export const wholeLeft = (x: number) => money(Math.floor(x), { digits: 0 });
/** The same amount without its minus: how much too much. */
const missing = (x: number) => whole(-Math.floor(x));

/** Envelopes in one card: all of them up to eight, else the seven closest to their end. */
export const TILES = 8;
export function tilesOf(all: Tile[]): { shown: Tile[]; more: number } {
  if (all.length <= TILES) return { shown: all, more: 0 };
  const share = (e: Tile) => (e.over ? e.left : e.amount > 0 ? e.left / e.amount : 1);
  const closest = [...all].sort((a, b) => Number(b.over) - Number(a.over) || share(a) - share(b));
  return { shown: closest.slice(0, TILES - 1), more: all.length - TILES + 1 };
}

const monthIndex = (d: string) => Number(d.slice(5, 7)) - 1;
export const daysOf = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/** The main number of the month and one sentence about it. */
export function headline(d: Dashboard, canWrite: boolean) {
  const b = d.budget;
  const today = b.days.at(-1) ?? 0;
  if (!b.envelopes.length) {
    const before = b.previous?.[Math.min(b.days.length, b.previous.length) - 1];
    const difference = before === undefined ? 0 : Math.round(today) - Math.round(before);
    const last = inMonthNamed((monthIndex(b.month) + 11) % 12);
    return {
      heading: tr('dashboard.spentIn', { month: inMonthNamed(monthIndex(b.month)) }),
      amount: whole(today),
      bad: false,
      pill: null,
      say:
        before === undefined
          ? tr('dashboard.sinceFirst')
          : difference === 0
            ? tr('dashboard.sameAsBefore', { month: last })
            : tr(difference < 0 ? 'dashboard.lessThanBefore' : 'dashboard.moreThanBefore', {
                amount: whole(Math.abs(difference)),
                month: last,
              }),
    };
  }
  const perDay = wholeLeft(b.perDay);
  const pool = canWrite && b.pool !== null && b.pool >= 1;
  return {
    heading: tr(b.state === 'over' ? 'dashboard.over' : 'dashboard.toSpend'),
    amount: b.left < 0 ? missing(b.left) : wholeLeft(b.left),
    bad: b.state === 'over',
    pill:
      b.state === 'over'
        ? null
        : b.state === 'fast'
          ? { kind: 'warn' as const, label: tr('dashboard.tooFast') }
          : { kind: 'ok' as const, label: tr('dashboard.onPace') },
    say:
      b.state === 'over'
        ? pool
          ? tr('dashboard.poolCanHelp', { amount: wholeLeft(b.pool!) })
          : tr('dashboard.overSay')
        : b.left < 1
          ? tr('dashboard.planUsed')
          : b.state === 'fast'
            ? tr('dashboard.slowDown', { amount: perDay })
            : tr('dashboard.perDay', { amount: perDay, month: monthsOf()[monthIndex(b.month)]! }),
  };
}

/** What the chart says of one day. */
export function dayText(d: Dashboard, i: number): string {
  const b = d.budget;
  const date = dayOfMonth(`${b.month}-${String(i + 1).padStart(2, '0')}`);
  const spent = whole(b.days[i] ?? 0);
  if (b.envelopes.length)
    return tr('dashboard.dayPace', { date, spent, even: whole((b.amount * (i + 1)) / daysOf(b.month)) });
  const before = b.previous?.[i];
  return before === undefined
    ? tr('dashboard.daySpent', { date, spent })
    : tr('dashboard.dayBefore', {
        date,
        spent,
        month: inMonthNamed((monthIndex(b.month) + 11) % 12),
        before: whole(before),
      });
}

/** One row of things to do. */
export interface Todo {
  key: string;
  text: string;
  note?: string;
  action?: string;
  link?: string;
  query?: Record<string, string>;
  /** Marked as done here instead of on another screen. */
  done?: 'payFirst' | 'week52';
  /** Reminders behind the row, which can be put off or closed. */
  reminders?: string[];
  /** A drawing of the crest or of a moment beside the text. */
  picture?: PictureOf;
  /** News of the crest, which an "x" closes; the closest rule, which is put off or closed as a reminder is. */
  badge?: 'news' | 'closest';
}

/** As many rows show before "Jeszcze n". */
export const SHOWN = 3;

/**
 * Adds what the crest brings: the news take the last of the rows shown first, so urgent ones stay above them; the
 * closest rule never met stands calm at the end.
 */
export function withBadges(
  list: Todo[],
  news: NewsRow | null,
  closest: { rule: RuleState; key: string } | null,
): Todo[] {
  const all = [...list];
  if (news)
    all.splice(Math.min(all.length, SHOWN - 1), 0, {
      key: 'badges',
      text: news.text,
      action: tr('badges.see'),
      link: '/crest',
      query: news.open ? { open: news.open } : undefined,
      picture: news.picture,
      badge: 'news',
    });
  if (closest) {
    const { id } = closest.rule;
    const place = RULE_PLACES[id];
    all.push({
      key: closest.key,
      text: tr('badges.closestRow', { name: RULES[id].name }),
      note: stateText(closest.rule),
      action: place.action,
      link: place.link,
      query: place.query,
      reminders: [closest.key],
      badge: 'closest',
    });
  }
  return all;
}

const expenses = (n: number) => plural(n, 'dashboard.spendingCount');

/** Everything to do in one list: envelopes over their amount, reminders by date, steps of saving, then the data. */
export function todos(d: Dashboard, due: DueReminder[], canWrite: boolean): Todo[] {
  const list: Todo[] = [];
  const b = d.budget;
  const envelopes = d.methods.budget === 'envelopes' && b.envelopes.length > 0;
  // Without any spending the first card asks for envelopes itself.
  if (canWrite && d.methods.budget === 'envelopes' && !b.envelopes.length && b.days.at(-1))
    list.push({
      key: 'start',
      text: tr('dashboard.setAmounts'),
      note: tr('dashboard.setAmountsText'),
      action: tr('common.envelopes'),
      link: '/envelopes',
    });

  const over = due.filter((r) => r.kind === 'envelope');
  const tiles = b.envelopes.filter((e) => e.over).sort((x, y) => x.left - y.left);
  if (over.length && tiles.length) {
    const amount = missing(tiles.reduce((s, e) => s + e.left, 0));
    const [one] = tiles;
    list.push({
      key: 'over',
      text:
        tiles.length === 1
          ? tr('dashboard.tooMuchIn', { name: one!.name, amount })
          : tr('dashboard.tooMuchInMany', { count: plural(tiles.length, 'dashboard.inEnvelopes'), amount }),
      note: tiles.length === 1 ? undefined : tiles.map((e) => e.name).join(', '),
      action: canWrite ? tr('dashboard.topUp') : tr('dashboard.see'),
      link: '/envelopes',
      query: tiles.length === 1 ? { envelope: String(one!.id) } : undefined,
      reminders: over.map((r) => r.key),
    });
  }
  for (const r of due.filter((x) => x.kind !== 'envelope').sort((x, y) => x.day.localeCompare(y.day)))
    list.push({
      key: r.key,
      text: r.text,
      action: r.action ?? undefined,
      link: r.link ?? undefined,
      reminders: [r.key],
    });

  if (d.methods.payFirst)
    list.push({
      key: 'payFirst',
      text: tr('dashboard.setAside', { amount: whole(d.methods.payFirst.amount) }),
      note: tr('dashboard.payFirstShare', {
        percent: d.methods.payFirst.percent,
        month: longMonth(d.methods.payFirst.month),
      }),
      done: 'payFirst',
    });
  if (d.methods.week52)
    list.push({
      key: 'week52',
      text: tr('dashboard.setAside', { amount: whole(d.methods.week52.amount ?? 0) }),
      note: tr('dashboard.week52', { week: d.methods.week52.week! }),
      done: 'week52',
    });
  if (!canWrite) return list;

  if (envelopes && b.pool !== null && Math.abs(b.pool) >= 1)
    list.push({
      key: 'pool',
      text: tr(b.pool > 0 ? 'dashboard.toDistribute' : 'dashboard.givenTooMuch', {
        amount: b.pool > 0 ? wholeLeft(b.pool) : missing(b.pool),
      }),
      action: tr(b.pool > 0 ? 'dashboard.distribute' : 'dashboard.fix'),
      link: '/envelopes',
      query: { set: '1' },
    });
  const t = d.todo;
  // A shop in no envelope is assigned there once; without envelopes each purchase gets a category.
  if (t.uncategorized && !envelopes)
    list.push({
      key: 'uncategorized',
      text: tr('dashboard.uncategorized', { uncategorized: expenses(t.uncategorized) }),
      action: tr('dashboard.assign'),
      link: '/transactions',
      query: { category: 'none', kind: 'expense' },
    });
  if (t.noEnvelope && envelopes)
    list.push({
      key: 'noEnvelope',
      text: tr('dashboard.outsideEnvelopes', { noEnvelope: expenses(t.noEnvelope) }),
      action: tr('dashboard.assign'),
      link: '/envelopes',
      query: { loose: '1' },
    });
  if (d.accounts.skipped && !d.accounts.known)
    list.push({
      key: 'balance',
      text: tr('dashboard.setBalance'),
      note: tr('dashboard.setBalanceText'),
      action: tr('common.accounts'),
      link: '/transactions/accounts',
    });
  if (t.noPrices.length)
    list.push({
      key: 'noPrices',
      text: tr('dashboard.noPrices', { noPrices: t.noPrices.join(', ') }),
      action: tr('dashboard.fix'),
      link: '/investments',
    });
  return list;
}

export interface Change {
  id: 'accounts' | 'loans';
  name: string;
  note: string;
  amount: number;
  change: number | null;
  /** Good news for the home: more money, less debt. */
  good: boolean;
  line: number[];
  link: string;
}

/** What the home has on accounts and owes, each once, with the change of the month. */
export function changes(d: Dashboard, on: (f: FeatureId) => boolean): Change[] {
  const row = (x: Omit<Change, 'good' | 'change' | 'line'>, t: Trend, less = false): Change => ({
    ...x,
    change: t.change,
    good: less ? (t.change ?? 0) <= 0 : (t.change ?? 0) >= 0,
    line: t.line,
  });
  const { accounts: a, loans: l } = d;
  const jars = d.methods.jars?.saved ?? 0;
  const out: Change[] = [];
  if (a.known)
    out.push(
      row(
        {
          id: 'accounts',
          name: tr('dashboard.onAccounts'),
          note: jars
            ? tr('dashboard.inJars', { amount: whole(jars) })
            : a.skipped
              ? tr('dashboard.skipped', { count: a.skipped })
              : tr('dashboard.balanceToday'),
          amount: a.balance,
          link: '/transactions/accounts',
        },
        a,
      ),
    );
  if (l && on('loans'))
    out.push(
      row(
        {
          id: 'loans',
          name: tr('common.loans'),
          note: l.balance > 0 ? tr('dashboard.leftToPay') : tr('dashboard.paidOff'),
          amount: l.balance,
          link: '/loans',
        },
        l,
        true,
      ),
    );
  return out;
}

/** One named and signed change of the card of investments. */
export interface Fact {
  id: 'session' | 'month' | 'result';
  label: string;
  amount: string;
  note: string;
  tone: 'up' | 'down' | 'none';
}

const signedWhole = (x: number) => money(Math.round(x), { digits: 0, sign: true });
const toneOf = (x: number) => (Math.round(x) > 0 ? 'up' : Math.round(x) < 0 ? 'down' : 'none');

/** The changes of the investments that are known: the last session, this month and the whole result. */
export function portfolioFacts(i: NonNullable<Dashboard['investments']>): Fact[] {
  const out: Fact[] = [];
  if (i.session) {
    const { change, pct, date } = i.session;
    out.push({
      id: 'session',
      label: tr('investments.lastSession'),
      amount: signedWhole(change),
      note: pct === null ? day(date) : `${percent(pct, { sign: true })}, ${day(date)}`,
      tone: toneOf(change),
    });
  }
  if (i.change !== null)
    out.push({
      id: 'month',
      label: tr('dashboard.monthResult'),
      amount: signedWhole(i.change),
      note: '',
      tone: toneOf(i.change),
    });
  if (i.result)
    out.push({
      id: 'result',
      label: tr('investments.resultSinceStart'),
      amount: signedWhole(i.result.amount),
      note: i.result.share === null ? '' : percent(i.result.share, { sign: true }),
      tone: toneOf(i.result.amount),
    });
  return out;
}

/** A card of the dashboard: the pillar it belongs to and whether it shows before anyone arranges them. */
export interface CardDef {
  id: string;
  label: string;
  feature?: FeatureId;
  visible: boolean;
  /** Where a layout saved before the card existed gets it: right after this card. */
  after?: string;
  /** Its place on a computer: the main column, the column beside it, or across both. */
  place: 'main' | 'side' | 'across';
}

export const CARDS: CardDef[] = [
  { id: 'budget', label: tr('dashboard.toSpend'), feature: 'saving', visible: true, place: 'main' },
  {
    id: 'portfolio',
    label: tr('common.investments'),
    feature: 'investing',
    visible: true,
    after: 'budget',
    place: 'across',
  },
  { id: 'todo', label: tr('dashboard.toDo'), visible: true, place: 'side' },
  { id: 'ahead', label: tr('dashboard.ahead'), feature: 'saving', visible: true, place: 'side' },
  { id: 'changes', label: tr('dashboard.changes'), visible: true, place: 'across' },
  {
    id: 'recent',
    label: tr('dashboard.latestTransactions'),
    feature: 'saving',
    visible: false,
    place: 'across',
  },
];
/** Cards that became one, "What has changed". */
const JOINED = ['investments', 'loans', 'savings', 'accounts'];

/** A layout saved before some cards were joined: the joined one takes the first of their places. */
export function upgraded(saved: DashboardLayout | null): DashboardLayout | null {
  const first = saved?.order.find((id) => JOINED.includes(id));
  if (!saved || first === undefined || saved.order.includes('changes')) return saved;
  const old = saved.order.filter((id) => JOINED.includes(id));
  const kept = (ids: string[]) => ids.filter((id) => !JOINED.includes(id));
  return {
    order: kept(saved.order.map((id) => (id === first ? 'changes' : id))),
    hidden: [...kept(saved.hidden), ...(old.every((id) => saved.hidden.includes(id)) ? ['changes'] : [])],
  };
}

export interface Placed {
  card: CardDef;
  shown: boolean;
}

/**
 * Cards in the saved order; a card the saved layout does not know yet goes right after its `after` card, else
 * last, as visible as by default.
 */
export function arrange(cards: CardDef[], layout: DashboardLayout | null): Placed[] {
  const saved = upgraded(layout);
  const order = saved?.order ?? [];
  const all = cards
    .filter((c) => order.includes(c.id))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  for (const card of cards.filter((c) => !order.includes(c.id))) {
    const at = all.findIndex((c) => c.id === card.after);
    all.splice(at < 0 ? all.length : at + 1, 0, card);
  }
  return all.map((card) => ({
    card,
    shown: order.includes(card.id) ? !saved!.hidden.includes(card.id) : card.visible,
  }));
}

/**
 * Moves card `id` one place up (-1) or down (1) among the cards `available` now, leaving the cards of
 * switched off pillars where they were.
 */
export function move(placed: Placed[], id: string, by: -1 | 1, available: (c: CardDef) => boolean): Placed[] {
  const at = placed.findIndex((p) => p.card.id === id);
  let to = at + by;
  while (to >= 0 && to < placed.length && !available(placed[to]!.card)) to += by;
  if (at < 0 || to < 0 || to >= placed.length) return placed;
  const next = [...placed];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}

/**
 * The order on a computer: the cards of the side column after the main card move up right behind it, so they stay
 * beside it and the cards across both columns come below them.
 */
export function wide(ids: string[]): string[] {
  const place = (id: string) => CARDS.find((c) => c.id === id)?.place;
  const main = ids.findIndex((id) => place(id) === 'main');
  if (main < 0) return ids;
  const after = ids.slice(main + 1);
  const sides = after.filter((id) => place(id) === 'side');
  return [...ids.slice(0, main + 1), ...sides, ...after.filter((id) => place(id) !== 'side')];
}

export const toLayout = (placed: Placed[]): DashboardLayout => ({
  order: placed.map((p) => p.card.id),
  hidden: placed.filter((p) => !p.shown).map((p) => p.card.id),
});

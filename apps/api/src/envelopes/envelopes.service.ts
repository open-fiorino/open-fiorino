import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { CategoriesService } from '../bank/categories.service.js';
import { COMPANIES, KINDS } from '../bank/companies.js';
import { type CategoryKey, personalLines, startingName } from '../bank/engine.js';
import { householdOthers } from '../bank/privacy.service.js';
import { BillsService, type Payment } from '../bills/bills.service.js';
import {
  Access,
  countedParts,
  countedTx,
  inPln,
  maybeDuplicate,
  mayWrite,
  type Member,
  type Scope,
  seenTx,
  seesCategory,
  seesPersonal,
  Writes,
} from '../common/access.js';
import { daysBetween, monthRange, shiftMonth, today } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';
import { month } from '../common/zod.js';
import { Db, type Queryable } from '../db/db.service.js';
import { locale, ownAmount, problem, says, tr } from '../i18n/texts.js';
import { type JarMoney, JarsService } from '../savings/jars.service.js';
import { amountAt, chain, firstAmount, incomeOf, mean, type MonthInput, type MonthState } from './engine.js';
import { JoiningService } from './joining.service.js';
import { forPerson, planFrom, setAmount } from './plans.js';
import { COLORS, type EnvelopeIcon, FIXED_COLOR, freeColor, ICONS, STARTING_ENVELOPES } from './starting.js';

const id = z.number().int().positive();
const name = z
  .string(says('common.giveName'))
  .trim()
  .min(1, says('common.giveName'))
  .max(40, says('envelopes.max40'));
const amount = z
  .number(says('common.giveAmount'))
  .min(0, says('common.amountNegative'))
  .max(1e9, says('common.amountTooLarge'));
const look = {
  color: z
    .number()
    .int()
    .min(0)
    .max(COLORS - 1),
  icon: z.enum(ICONS),
  userId: z.number(says('envelopes.pickPerson')).int().positive().nullable(),
};

export const MonthQuery = z.object({ month });
export const NewEnvelope = z.object({
  month,
  name,
  amount: amount.default(0),
  color: look.color.optional(),
  icon: look.icon.default('envelope'),
  userId: look.userId.default(null),
});
export const CategoryName = z.object({ name });
export const EnvelopePatch = z.object({ name, ...look, keep: z.boolean() }).partial();
/** Amounts of a month for any of its envelopes and jars. */
export const Amounts = z.object({
  month,
  /** Also of the months after it, or of this one only. */
  following: z.boolean(),
  envelopes: z.array(z.object({ id, amount })).max(100).default([]),
  jars: z.array(z.object({ id, amount })).max(100).default([]),
});
export const Start = z.object({
  month,
  items: z
    .array(
      z.object({
        key: z.enum(STARTING_ENVELOPES.map((e) => e.key) as [CategoryKey, ...CategoryKey[]]),
        amount,
      }),
    )
    .max(STARTING_ENVELOPES.length),
  jars: Amounts.shape.jars,
});
/** One end of a move; an empty one is the money to distribute. */
const side = z
  .object({ envelope: id.optional(), jar: id.optional() })
  .refine((s) => s.envelope === undefined || s.jar === undefined, says('envelopes.pickEnvelope'));
export const Move = z.object({
  month,
  from: side,
  to: side,
  amount: z.number(says('common.giveAmount')).positive(says('envelopes.amountAboveZero')).max(1e9),
});
export type NewEnvelope = z.infer<typeof NewEnvelope>;
export type EnvelopePatch = z.infer<typeof EnvelopePatch>;
export type Amounts = z.infer<typeof Amounts>;
export type Start = z.infer<typeof Start>;
export type Move = z.infer<typeof Move>;
type Side = z.infer<typeof side>;

const pln = (x: number) =>
  new Intl.NumberFormat(locale(), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: 'always',
  }).format(x);

const SPENDING = `NOT t.transfer AND t.amount < 0 AND t.date BETWEEN $2::date AND $3::date`;
/** Months the usual income and spending are the average of. */
const USUAL = 3;

interface Row {
  id: number;
  name: string;
  color: number;
  icon: EnvelopeIcon;
  keep: boolean;
  userId: number | null;
  person: string | null;
  categories: { id: number; name: string }[];
}
interface Spent {
  month: string;
  categoryId: number | null;
  hiddenBy: number | null;
  spent: number;
  count: number;
  noRate: number;
}
interface MoveRow {
  month: string;
  from: number | null;
  to: number | null;
  amount: number;
}

/** Everything a month is counted from, for one person, in grosze. */
interface Book {
  /** The first month whose money passes on; null in a home that has not started. */
  start: string | null;
  rows: Row[];
  fixedId: number | null;
  spent: Spent[];
  payments: Payment[];
  claimed: number[];
  jars: JarMoney[];
  /** Real income by month. */
  income: Map<string, number>;
  /** Full months the usual amounts come from. */
  before: string[];
  /** Amounts of the last month without moved money, and whether they were set for it. */
  base: Map<number, number>;
  set: boolean;
  months: MonthState[];
  inputs: MonthInput[];
}

/**
 * Envelopes of a home: a category with an amount for every month, beside its regular payments and jars. Envelopes are
 * the household's; income and spending count only accounts the person sees in full.
 */
@Injectable()
export class EnvelopesService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly bills: BillsService,
    private readonly jars: JarsService,
    private readonly categories: CategoriesService,
    private readonly joining: JoiningService,
  ) {}

  async month(who: Member | Scope, m: string, day = today()) {
    const scope = 'member' in who ? who : await this.access.scope(who);
    const [book, others, duplicates] = await Promise.all([
      this.book(this.db, scope, m, day),
      householdOthers(this.db, scope.member),
      this.duplicates(scope, m),
    ]);
    return this.view(scope, book, m, day, others, duplicates);
  }

  /**
   * The month for the dashboard, with everyday spending of each day: what the envelopes spent, or without envelopes
   * everything but regular payments, then with the month before too. Purchases hidden from the member are in neither.
   */
  async daily(scope: Scope, m: string, day: string) {
    const before = shiftMonth(m, -1);
    const [book, others, duplicates] = await Promise.all([
      this.book(this.db, scope, m, day, before),
      householdOthers(this.db, scope.member),
      this.duplicates(scope, m),
    ]);
    const rows = await this.db.query<{ date: string; categoryId: number | null; spent: number }>(
      `SELECT t.date, t.category_id AS "categoryId", coalesce(sum(-t.pln), 0) AS spent
       FROM ${countedParts('$4')} t
       WHERE t.account_id = ANY($1::bigint[]) AND ${SPENDING} AND t.hidden_by IS NULL
         AND t.tx_id <> ALL ($5::bigint[]) GROUP BY 1, 2`,
      [scope.home(), monthRange(before).from, monthRange(m).to, scope.member.id, book.claimed],
    );
    const envelopeOf = categoryMap(book);
    const everyday = rows.filter((r) =>
      book.rows.length
        ? r.categoryId !== null && envelopeOf.has(r.categoryId)
        : r.categoryId === null || r.categoryId !== book.fixedId,
    );
    return { month: this.view(scope, book, m, day, others, duplicates), everyday };
  }

  /**
   * Everyday spending by whole month as the dashboard counts it without envelopes: all but regular payments, without
   * purchases hidden from the member; `noRate` counts those without a rate in PLN.
   */
  async everydayByMonth(scope: Scope, first: string, last: string) {
    const child = scope.member.role === 'child';
    const [fixed, payments] = await Promise.all([
      child ? null : this.fixedCategory(this.db, scope.householdId),
      child ? { claimed: [] } : this.bills.payments(scope, first, last),
    ]);
    return this.db.query<{ month: string; spent: number; noRate: number }>(
      `SELECT to_char(t.date, 'YYYY-MM') AS month, coalesce(sum(-t.pln), 0) AS spent,
              (count(DISTINCT t.tx_id) FILTER (WHERE t.pln IS NULL))::int AS "noRate"
       FROM ${countedParts('$4')} t
       WHERE t.account_id = ANY($1::bigint[]) AND ${SPENDING} AND t.hidden_by IS NULL
         AND t.tx_id <> ALL ($5::bigint[]) AND t.category_id IS DISTINCT FROM $6::bigint GROUP BY 1`,
      [scope.home(), monthRange(first).from, monthRange(last).to, scope.member.id, payments.claimed, fixed],
    );
  }

  /**
   * Where spending belongs: categories with an envelope or of payments (`inside`), and transactions that paid a regular
   * payment of the months from `first` (`claimed`; without a month: of the last year).
   */
  async places(q: Queryable, scope: Scope, m: string | null, first?: string) {
    const last = m ?? today().slice(0, 7);
    const [rows, fixed, payments] = await Promise.all([
      this.rows(q, scope.member),
      this.fixedCategory(q, scope.householdId),
      this.bills.payments(scope, first ?? m ?? shiftMonth(last, -11), last),
    ]);
    const envelopeOf = categoryMap({ rows });
    return {
      envelopeOf,
      inside: [...envelopeOf.keys(), ...(fixed === null ? [] : [fixed])],
      claimed: payments.claimed,
      rows,
      fixed,
      payments: payments.items,
    };
  }

  private rows(q: Queryable, member: Member) {
    return q.query<Row>(
      `SELECT e.id, e.name, e.color, e.icon, e.keep, e.user_id AS "userId", u.name AS person,
              coalesce((SELECT json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.name)
                        FROM envelope_categories ec JOIN categories c ON c.id = ec.category_id
                        WHERE ec.envelope_id = e.id), '[]') AS categories
       FROM envelopes e LEFT JOIN users u ON u.id = e.user_id
       WHERE e.household_id = $1 AND ${seesPersonal('e.user_id', member)} ORDER BY e.created_at, e.id`,
      [member.householdId],
    );
  }

  /** The category of regular payments; null when it is an envelope of its own, as in a home from before. */
  private async fixedCategory(q: Queryable, householdId: number): Promise<number | null> {
    const [row] = await q.query<{ id: number }>(
      `SELECT c.id FROM categories c WHERE c.household_id = $1 AND c.key = 'fixed'
         AND NOT EXISTS (SELECT 1 FROM envelope_categories e WHERE e.category_id = c.id)`,
      [householdId],
    );
    return row?.id ?? null;
  }

  private view(
    scope: Scope,
    book: Book,
    m: string,
    day: string,
    others: { id: number; name: string }[],
    duplicates: number,
  ) {
    const child = scope.member.role === 'child';
    const now = book.months.at(-1)!;
    const input = book.inputs.at(-1)!;
    const { from, to } = monthRange(m);
    const usual = this.usual(book, m);
    const envelopeOf = categoryMap(book);
    const inMonth = book.spent.filter((s) => s.month === m);
    const counts = new Map<number, number>();
    for (const s of inMonth) {
      const e = s.hiddenBy === null && s.categoryId !== null ? envelopeOf.get(s.categoryId) : undefined;
      if (e !== undefined) counts.set(e, (counts.get(e) ?? 0) + s.count);
    }
    const envelopes = book.rows.map((r) => {
      const s = now.envelopes.get(r.id)!;
      return {
        id: r.id,
        name: r.name,
        color: r.color,
        icon: r.icon,
        keep: r.keep,
        userId: r.userId,
        person: r.person,
        /** More than one only in an envelope from before one was one category. */
        categories: r.categories,
        amount: fromGrosze(s.given),
        /** The amount set for the month, without money moved in it. */
        base: fromGrosze(book.base.get(r.id) ?? 0),
        carried: fromGrosze(s.carried),
        spent: fromGrosze(s.spent),
        left: fromGrosze(s.left),
        over: s.left < 0,
        count: counts.get(r.id) ?? 0,
        usual: usual.envelopes.has(r.id) ? fromGrosze(usual.envelopes.get(r.id)!) : null,
      };
    });
    const outside = inMonth.filter((s) => s.hiddenBy === null && !isInside(s, envelopeOf, book.fixedId));
    const personal = child
      ? []
      : personalLines(
          others,
          inMonth.flatMap((s) =>
            s.hiddenBy === null ? [] : [{ userId: s.hiddenBy, amount: fromGrosze(s.spent) }],
          ),
        );
    const spentAll = inMonth.reduce((s, x) => s + x.spent, 0) + paidIn(book.payments, m);
    const left = [...now.envelopes.values()].reduce((s, e) => s + e.left, 0);
    const daysLeft = day < from ? daysBetween(from, to) + 1 : day > to ? 0 : daysBetween(day, to) + 1;
    const real = book.income.get(m) ?? 0;
    const jars = book.jars.map((j) => this.jars.view(scope.member, j, m));
    return {
      month: m,
      from,
      to,
      /** Whether the home uses envelopes at all. */
      started: book.start !== null && (book.rows.length > 0 || book.jars.length > 0),
      /** Whether somebody set amounts for this very month; else they come from an earlier one. */
      set: book.set,
      canChange: mayWrite(scope.member),
      /** Money of the month; null for a child, who sees only what is theirs. */
      money: child
        ? null
        : {
            income: fromGrosze(input.income),
            /** The income is the usual one, as this month's has not come yet. */
            usualIncome: input.income !== real,
            passed: fromGrosze(now.passed),
            spent: fromGrosze(spentAll),
            balance: fromGrosze(input.income - spentAll),
            pool: fromGrosze(now.pool),
          },
      envelopes,
      totals: {
        amount: fromGrosze([...now.envelopes.values()].reduce((s, e) => s + e.given + e.carried, 0)),
        spent: fromGrosze([...now.envelopes.values()].reduce((s, e) => s + e.spent, 0)),
        left: fromGrosze(left),
        over: envelopes.filter((e) => e.over).length,
        /** What can still be spent each day; null when the month is over. */
        perDay: daysLeft > 0 ? fromGrosze(Math.max(0, Math.floor(left / daysLeft))) : null,
        daysLeft,
      },
      fixed: child ? null : this.fixed(book, m),
      jars,
      unassigned: child
        ? { amount: 0, count: 0 }
        : {
            amount: fromGrosze(outside.reduce((s, x) => s + x.spent, 0)),
            count: outside.reduce((s, x) => s + x.count, 0),
          },
      personal,
      noRate: inMonth.reduce((n, s) => n + s.noRate, 0),
      duplicates,
    };
  }

  /** Regular payments of a month as one envelope that sums itself. */
  private fixed(book: Book, m: string) {
    const items = book.payments.filter((p) => p.month === m);
    const other = book.spent
      .filter(
        (s) => s.month === m && s.hiddenBy === null && s.categoryId !== null && s.categoryId === book.fixedId,
      )
      .reduce((s, x) => ({ amount: s.amount + x.spent, count: s.count + x.count }), { amount: 0, count: 0 });
    const due = items.filter((p) => !p.paid);
    const sum = (xs: Payment[]) => fromGrosze(xs.reduce((s, p) => s + p.amount, 0));
    return {
      name: startingName('fixed'),
      color: FIXED_COLOR,
      icon: 'payments',
      amount: fromGrosze(grosze(sum(items)) + other.amount),
      /** Some amounts are only the usual ones. */
      estimated: due.some((p) => p.estimated),
      due: { amount: sum(due), count: due.length, estimated: due.some((p) => p.estimated) },
      /** Spending in the category of payments that belongs to none of them. */
      other: { amount: fromGrosze(other.amount), count: other.count },
      items: items.map((p) => ({
        ...p,
        amount: fromGrosze(p.amount),
        usual: p.usual === null ? null : fromGrosze(p.usual),
        /** How much less (more: below zero) a changing payment cost than usual. */
        saved: p.paid && p.usual !== null ? fromGrosze(p.usual - p.amount) : null,
      })),
    };
  }

  /** Which of these months, in order, had money in envelopes, spending from them and none over its amount. */
  async kept(scope: Scope, months: string[]): Promise<Set<string>> {
    if (!months.length) return new Set();
    const book = await this.book(this.db, scope, months.at(-1)!, today(), months[0]);
    const good = book.months.filter((x) => {
      const all = [...x.envelopes.values()];
      const sum = (of: (e: (typeof all)[number]) => number) => all.reduce((s, e) => s + of(e), 0);
      return sum((e) => e.given + e.carried) > 0 && sum((e) => e.spent) > 0 && all.every((e) => e.left >= 0);
    });
    return new Set(good.map((x) => x.month).filter((x) => months.includes(x)));
  }

  /** What the envelopes screen counts, from the first month money passes on (or an earlier `from`) to `m`. */
  private async book(q: Queryable, scope: Scope, m: string, day: string, from?: string): Promise<Book> {
    const { householdId, member } = scope;
    const start = await planFrom(q, householdId);
    const passing = start && start < m ? start : m;
    const first = from && from < passing ? from : passing;
    const current = day.slice(0, 7);
    const base = m < current ? m : current;
    const usualFrom = shiftMonth(base, -USUAL);
    const since = usualFrom < first ? usualFrom : first;
    const child = member.role === 'child';
    const [rows, fixed, plans, moves, jars, payments, income] = await Promise.all([
      this.rows(q, member),
      this.fixedCategory(q, householdId),
      q.query<{ id: number; month: string; amount: number }>(
        `SELECT p.envelope_id AS id, to_char(p.month, 'YYYY-MM') AS month, p.amount FROM envelope_plans p
         JOIN envelopes e ON e.id = p.envelope_id WHERE e.household_id = $1`,
        [householdId],
      ),
      q.query<MoveRow>(
        `SELECT to_char(month, 'YYYY-MM') AS month, from_envelope AS "from", to_envelope AS "to", sum(amount) AS amount
         FROM envelope_moves WHERE household_id = $1 AND (from_envelope IS NOT NULL OR to_envelope IS NOT NULL)
         GROUP BY 1, 2, 3`,
        [householdId],
      ),
      this.jars.money(q, member),
      child ? { items: [], claimed: [] } : this.bills.payments(scope, first, m, day),
      this.incomes(q, scope, since, m),
    ]);
    const spent = await this.spending(q, scope, since, m, payments.claimed);
    const book: Book = {
      start,
      rows,
      spent,
      jars,
      income,
      before: [],
      months: [],
      inputs: [],
      base: new Map(),
      set: false,
      fixedId: child ? null : fixed,
      payments: payments.items,
      claimed: payments.claimed,
    };
    const active = new Set([...income.keys(), ...spent.map((s) => s.month)]);
    book.before = Array.from({ length: USUAL }, (_, i) => shiftMonth(base, i - USUAL)).filter((x) =>
      active.has(x),
    );
    const usualIncome = mean(book.before.map((x) => income.get(x) ?? 0));

    const envelopeOf = categoryMap(book);
    for (let x = first; x <= m; x = shiftMonth(x, 1)) {
      const envelopes = new Map(
        rows.map((r) => {
          const own = plans.filter((p) => p.id === r.id).map((p) => ({ ...p, amount: grosze(p.amount) }));
          // Before the first month amounts were set for each month apart.
          const set =
            start !== null && x >= start ? amountAt(own, x) : (own.find((p) => p.month === x)?.amount ?? 0);
          if (x === m) {
            book.base.set(r.id, set);
            if (own.some((p) => p.month === m)) book.set = true;
          }
          const moved = moves
            .filter((v) => v.month === x)
            .reduce(
              (s, v) => s + (v.to === r.id ? grosze(v.amount) : 0) - (v.from === r.id ? grosze(v.amount) : 0),
              0,
            );
          return [r.id, { given: set + moved, spent: 0 }];
        }),
      );
      let [outside, others] = [0, 0];
      for (const s of spent.filter((y) => y.month === x)) {
        const e = s.hiddenBy === null && s.categoryId !== null ? envelopeOf.get(s.categoryId) : undefined;
        if (e !== undefined) envelopes.get(e)!.spent += s.spent;
        else if (s.hiddenBy === null && s.categoryId !== null && s.categoryId === book.fixedId)
          others += s.spent;
        else outside += s.spent;
      }
      const due = book.payments.filter((p) => p.month === x);
      book.inputs.push({
        month: x,
        ended: x < current,
        income: incomeOf(
          income.get(x) ?? 0,
          usualIncome,
          x < current ? 'past' : x > current ? 'coming' : 'now',
        ).amount,
        envelopes,
        fixed: { given: due.reduce((s, p) => s + p.amount, 0) + others, spent: paidIn(due, x) + others },
        jars: jars.reduce((s, j) => s + j.given(x), 0),
        outside,
      });
    }
    // Before the first month nothing passes on, so each earlier one stands alone.
    const keeps = new Set(rows.filter((r) => r.keep).map((r) => r.id));
    const alone = book.inputs.filter((x) => x.month < passing);
    book.months = [
      ...alone.flatMap((x) => chain([x], keeps)),
      ...chain(book.inputs.slice(alone.length), keeps),
    ];
    return book;
  }

  /** Average spending of the months before, by envelope and by category; empty without any. */
  private usual(book: Book, m: string) {
    const envelopeOf = categoryMap(book);
    const months = book.before.filter((x) => x < m);
    const envelopes = new Map<number, number>();
    const categories = new Map<number, number>();
    if (months.length) {
      const [byEnvelope, byCategory] = [new Map<number, number>(), new Map<number, number>()];
      for (const s of book.spent) {
        if (!months.includes(s.month) || s.hiddenBy !== null || s.categoryId === null) continue;
        byCategory.set(s.categoryId, (byCategory.get(s.categoryId) ?? 0) + s.spent);
        const e = envelopeOf.get(s.categoryId);
        if (e !== undefined) byEnvelope.set(e, (byEnvelope.get(e) ?? 0) + s.spent);
      }
      for (const r of book.rows) envelopes.set(r.id, Math.round((byEnvelope.get(r.id) ?? 0) / months.length));
      for (const [c, x] of byCategory) categories.set(c, Math.round(x / months.length));
    }
    return { envelopes, categories, months };
  }

  /** Income by month from home accounts seen in full, in grosze. */
  private async incomes(q: Queryable, scope: Scope, first: string, last: string) {
    const rows = await q.query<{ month: string; income: number }>(
      `SELECT to_char(t.date, 'YYYY-MM') AS month, coalesce(sum(${inPln('t', '$4')}), 0) AS income
       FROM ${countedTx('$4')} t
       WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount > 0
         AND t.date BETWEEN $2::date AND $3::date GROUP BY 1`,
      [scope.home(), monthRange(first).from, monthRange(last).to, scope.member.id],
    );
    return new Map(rows.map((r) => [r.month, grosze(r.income)]));
  }

  /**
   * Spending by month and category from home accounts seen in full, in grosze, without what paid a regular payment.
   * Purchases hidden from the member come only as sums by the person who hid them.
   */
  private async spending(q: Queryable, scope: Scope, first: string, last: string, claimed: number[]) {
    const rows = await q.query<Spent>(
      `SELECT to_char(t.date, 'YYYY-MM') AS month, t.category_id AS "categoryId", t.hidden_by AS "hiddenBy",
              coalesce(sum(-t.pln), 0) AS spent, count(DISTINCT t.tx_id)::int AS count,
              (count(DISTINCT t.tx_id) FILTER (WHERE t.pln IS NULL))::int AS "noRate"
       FROM ${countedParts('$4')} t
       WHERE t.account_id = ANY($1::bigint[]) AND ${SPENDING} AND t.tx_id <> ALL ($5::bigint[]) GROUP BY 1, 2, 3`,
      [scope.home(), monthRange(first).from, monthRange(last).to, scope.member.id, claimed],
    );
    return rows.map((r) => ({ ...r, spent: grosze(r.spent) }));
  }

  /** Expenses of the month left out as possible duplicates until the person decides. */
  private async duplicates(scope: Scope, m: string) {
    const { from, to } = monthRange(m);
    const row = await this.db.one<{ n: number }>(
      `SELECT count(*)::int AS n FROM ${seenTx('$4')} t
       WHERE t.account_id = ANY($1::bigint[]) AND ${SPENDING} AND ${maybeDuplicate('t.id', '$4')}`,
      [scope.home(), from, to, scope.member.id],
    );
    return row?.n ?? 0;
  }

  /** Ready envelopes for a home without any, with the usual spending as their first amounts. */
  async starting(who: Member, m: string, day = today()) {
    const scope = await this.access.scope(who);
    await this.db.tx((q) => this.categories.setup(q, who.householdId));
    const [book, seen] = await Promise.all([
      this.book(this.db, scope, m, day),
      this.db.query<{ id: number; name: string; key: string | null }>(
        `SELECT id, name, key FROM categories WHERE household_id = $1 AND ${seesCategory('id', '$2')} ORDER BY name`,
        [who.householdId, who.id],
      ),
    ]);
    const usual = this.usual(book, m);
    const taken = new Set(book.rows.flatMap((r) => r.categories.map((c) => c.id)));
    return {
      month: m,
      /** Whether any spending is known, so the amounts are more than guesses. */
      known: usual.months.length > 0,
      items: STARTING_ENVELOPES.map((e) => {
        const joined = seen.filter((c) => !taken.has(c.id) && this.joining.target(c) === e.key);
        const average = joined.reduce((s, c) => s + (usual.categories.get(c.id) ?? 0), 0);
        return {
          ...e,
          name: startingName(e.key),
          usual: fromGrosze(average),
          amount: fromGrosze(firstAmount(average)),
          /** Categories of the home that become this one. */
          joins: joined.filter((c) => c.key !== e.key).map((c) => c.name),
          examples: COMPANIES.filter((c) => KINDS[c.kind].category === e.key)
            .slice(0, 3)
            .map((c) => c.name),
        };
      }),
    };
  }

  /** "Zaczynamy": the ready envelopes with their amounts. Categories that fit one become it, and that can be undone. */
  @Writes()
  async start(who: Member, s: Start) {
    return this.db.tx(async (q) => {
      await this.categories.setup(q, who.householdId);
      await planFrom(q, who.householdId, s.month);
      await this.joining.joinInto(
        q,
        who,
        s.items.map((i) => i.key),
      );
      for (const i of s.items) {
        const look = STARTING_ENVELOPES.find((e) => e.key === i.key)!;
        const categoryId = await this.startingCategory(q, who.householdId, i.key);
        const [taken] = await q.query('SELECT 1 FROM envelope_categories WHERE category_id = $1', [
          categoryId,
        ]);
        if (taken) continue;
        const envelopeId = await this.insert(q, who.householdId, categoryId, { ...look, userId: null });
        await setAmount(q, 'envelope', envelopeId, s.month, i.amount, true);
      }
      await this.setJars(q, who, s.month, s.jars, true);
      return { created: s.items.length };
    });
  }

  /** By its key, else by its name: a home may have made one of that name itself. */
  private async startingCategory(q: Queryable, householdId: number, key: CategoryKey) {
    const [own] = await q.query<{ id: number }>(
      'SELECT id FROM categories WHERE household_id = $1 AND key = $2',
      [householdId, key],
    );
    if (own) return own.id;
    const [row] = await q.query<{ id: number }>(
      `INSERT INTO categories (household_id, key, name) VALUES ($1, $2, $3)
       ON CONFLICT (household_id, name) DO UPDATE SET key = excluded.key, user_id = NULL RETURNING id`,
      [householdId, key, startingName(key)],
    );
    return row!.id;
  }

  @Writes()
  async create(who: Member, e: NewEnvelope) {
    return this.db.tx(async (q) => {
      await this.categories.setup(q, who.householdId);
      await forPerson(q, who.householdId, e.userId);
      await planFrom(q, who.householdId, e.month);
      // A category of that name becomes the envelope; one that only somebody else knows of becomes common, and nobody is told.
      const [category] = await q.query<{ id: number; taken: boolean }>(
        `INSERT INTO categories (household_id, name) VALUES ($1, $2)
         ON CONFLICT (household_id, name) DO UPDATE SET user_id = NULL
         RETURNING id, EXISTS (SELECT 1 FROM envelope_categories x WHERE x.category_id = categories.id) AS taken`,
        [who.householdId, e.name],
      );
      if (category!.taken) throw this.nameTaken();
      const colors = await q.query<{ color: number }>('SELECT color FROM envelopes WHERE household_id = $1', [
        who.householdId,
      ]);
      const color = e.color ?? freeColor(colors.map((c) => c.color));
      const envelopeId = await this.insert(q, who.householdId, category!.id, { ...e, color });
      await setAmount(q, 'envelope', envelopeId, e.month, e.amount, true);
      return { id: envelopeId };
    });
  }

  /** An envelope of a category, under its name. */
  private async insert(
    q: Queryable,
    householdId: number,
    categoryId: number,
    e: { color: number; icon: EnvelopeIcon; userId: number | null },
  ) {
    const [row] = await this.unique(() =>
      q.query<{ id: number }>(
        `INSERT INTO envelopes (household_id, name, color, icon, user_id)
         SELECT $1, name, $3, $4, $5 FROM categories WHERE id = $2 RETURNING id`,
        [householdId, categoryId, e.color, e.icon, e.userId],
      ),
    );
    await q.query('INSERT INTO envelope_categories (category_id, envelope_id) VALUES ($1, $2)', [
      categoryId,
      row!.id,
    ]);
    return row!.id;
  }

  /** Its name is the name of its category too, so both change together. */
  @Writes()
  update(who: Member, envelopeId: number, p: EnvelopePatch): Promise<void> {
    return this.db.tx(async (q) => {
      await this.own(q, who.householdId, envelopeId);
      if (p.name !== undefined) {
        const own = await q.query<{ id: number }>(
          'SELECT category_id AS id FROM envelope_categories WHERE envelope_id = $1',
          [envelopeId],
        );
        await this.unique(() =>
          q.query('UPDATE envelopes SET name = $2 WHERE id = $1', [envelopeId, p.name]),
        );
        if (own.length === 1) await this.renameCategory(q, who, own[0]!.id, p.name);
      }
      if (p.userId !== undefined) await forPerson(q, who.householdId, p.userId);
      await q.query(
        `UPDATE envelopes SET color = coalesce($2, color), icon = coalesce($3, icon), keep = coalesce($4, keep),
                user_id = CASE WHEN $5 THEN $6::bigint ELSE user_id END WHERE id = $1`,
        [
          envelopeId,
          p.color ?? null,
          p.icon ?? null,
          p.keep ?? null,
          p.userId !== undefined,
          p.userId ?? null,
        ],
      );
    });
  }

  /** The name of a category, and of the envelope made of it. */
  @Writes()
  async rename(who: Member, categoryId: number, to: string): Promise<void> {
    await this.db.tx(async (q) => {
      const [c] = await q.query<{ envelopeId: number | null; alone: boolean }>(
        `SELECT ec.envelope_id AS "envelopeId",
                (SELECT count(*) FROM envelope_categories x WHERE x.envelope_id = ec.envelope_id) = 1 AS alone
         FROM categories c LEFT JOIN envelope_categories ec ON ec.category_id = c.id
         WHERE c.id = $1 AND c.household_id = $2 AND ${seesCategory('c.id', '$3')}`,
        [categoryId, who.householdId, who.id],
      );
      if (!c) throw new NotFoundException(problem('common.noCategory'));
      if (c.envelopeId !== null && c.alone)
        await this.unique(() => q.query('UPDATE envelopes SET name = $2 WHERE id = $1', [c.envelopeId, to]));
      await this.renameCategory(q, who, categoryId, to);
    });
  }

  private async renameCategory(q: Queryable, who: Member, categoryId: number, to: string) {
    const [other] = await q.query<{ id: number; seen: boolean }>(
      `SELECT id, ${seesCategory('id', '$4')} AS seen FROM categories WHERE household_id = $1 AND name = $2 AND id <> $3`,
      [who.householdId, to, categoryId, who.id],
    );
    if (other?.seen) throw this.nameTaken();
    // One the person does not know of steps aside, so its being there is not told.
    if (other)
      await q.query(`UPDATE categories SET name = name || ' (' || id || ')' WHERE id = $1`, [other.id]);
    await q.query('UPDATE categories SET name = $2 WHERE id = $1', [categoryId, to]);
  }

  /** Its category and transactions stay, then in no envelope. */
  @Writes()
  async remove(who: Member, envelopeId: number): Promise<void> {
    await this.db.tx(async (q) => {
      await this.own(q, who.householdId, envelopeId);
      // Kinds of shops sent here go where they went at first.
      await q.query(
        `DELETE FROM company_kinds k USING envelope_categories e
         WHERE e.envelope_id = $1 AND k.category_id = e.category_id`,
        [envelopeId],
      );
      await q.query('DELETE FROM envelopes WHERE id = $1', [envelopeId]);
    });
  }

  @Writes()
  async setAmounts(who: Member, a: Amounts): Promise<void> {
    await this.db.tx(async (q) => {
      await this.lock(q, who.householdId);
      await planFrom(q, who.householdId, a.month);
      const own = await q.query<{ id: number }>('SELECT id FROM envelopes WHERE household_id = $1', [
        who.householdId,
      ]);
      if (a.envelopes.some((e) => !own.some((o) => o.id === e.id))) throw this.none();
      for (const e of a.envelopes) await setAmount(q, 'envelope', e.id, a.month, e.amount, a.following);
      await this.setJars(q, who, a.month, a.jars, a.following);
    });
  }

  private async setJars(q: Queryable, who: Member, m: string, jars: Amounts['jars'], following: boolean) {
    if (!jars.length) return;
    const own = await q.query<{ id: number }>('SELECT id FROM jars WHERE household_id = $1', [
      who.householdId,
    ]);
    if (jars.some((j) => !own.some((o) => o.id === j.id)))
      throw new NotFoundException(problem('savings.noJar'));
    for (const j of jars) await setAmount(q, 'jar', j.id, m, j.amount, following);
  }

  /** Money from one envelope, jar or the money to distribute to another; a source gives at most what it has. */
  @Writes()
  async move(who: Member, v: Move, dryRun = false, day = today()) {
    const scope = (await this.access.scope(who)).whole;
    if (v.from.envelope === v.to.envelope && v.from.jar === v.to.jar)
      throw new BadRequestException(problem('envelopes.pickOtherEnvelope'));
    return this.db.tx(async (q) => {
      await this.lock(q, who.householdId);
      const before = await this.book(q, scope, v.month, day);
      const has = this.has(before, v.from, v.month);
      this.has(before, v.to, v.month);
      if (grosze(v.amount) > has)
        throw new BadRequestException(
          has > 0
            ? problem('envelopes.onlyLeft', { free: ownAmount(pln(fromGrosze(has))) })
            : problem('envelopes.nothingLeft'),
        );
      const [row] = await q.query<{ id: number }>(
        `INSERT INTO envelope_moves (household_id, month, from_envelope, from_jar, to_envelope, to_jar, amount, user_id)
         VALUES ($1, $2::date, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [
          who.householdId,
          `${v.month}-01`,
          v.from.envelope ?? null,
          v.from.jar ?? null,
          v.to.envelope ?? null,
          v.to.jar ?? null,
          v.amount,
          who.id,
        ],
      );
      const after = await this.book(q, scope, v.month, day);
      return {
        ...(dryRun ? {} : { id: row!.id }),
        from: fromGrosze(this.has(after, v.from, v.month)),
        to: fromGrosze(this.has(after, v.to, v.month)),
      };
    }, dryRun);
  }

  /** Takes a move back, unless one of its sides has changed since. */
  @Writes()
  async undoMove(who: Member, moveId: number): Promise<void> {
    const scope = (await this.access.scope(who)).whole;
    await this.db.tx(async (q) => {
      await this.lock(q, who.householdId);
      const [v] = await q.query<{ month: string; changed: boolean; toJar: number | null; amount: number }>(
        `SELECT to_char(m.month, 'YYYY-MM') AS month, m.to_jar AS "toJar", m.amount,
                EXISTS (SELECT 1 FROM envelope_moves o WHERE o.household_id = m.household_id AND o.month = m.month
                          AND o.id > m.id AND (o.from_envelope IN (m.from_envelope, m.to_envelope)
                            OR o.to_envelope IN (m.from_envelope, m.to_envelope)
                            OR o.from_jar IN (m.from_jar, m.to_jar) OR o.to_jar IN (m.from_jar, m.to_jar)))
                OR EXISTS (SELECT 1 FROM envelope_plans p WHERE p.envelope_id IN (m.from_envelope, m.to_envelope)
                             AND p.month <= m.month AND p.changed_at > m.created_at)
                OR EXISTS (SELECT 1 FROM jar_plans p WHERE p.jar_id IN (m.from_jar, m.to_jar)
                             AND p.month <= m.month AND p.changed_at > m.created_at) AS changed
         FROM envelope_moves m WHERE m.id = $1 AND m.household_id = $2`,
        [moveId, who.householdId],
      );
      if (!v) throw new NotFoundException(problem('envelopes.moveUndoTooLate'));
      const jar = v.toJar && (await this.jars.money(q, scope.member)).find((j) => j.jar.id === v.toJar);
      if (v.changed || (jar && jar.saved(v.month) < grosze(v.amount)))
        throw new ConflictException(problem('envelopes.moveUndoTooLate'));
      await q.query('DELETE FROM envelope_moves WHERE id = $1', [moveId]);
    });
  }

  /** What one side of a move has to give, in grosze. */
  private has(book: Book, s: Side, m: string): number {
    if (s.envelope !== undefined) {
      const e = book.months.at(-1)!.envelopes.get(s.envelope);
      if (!e) throw this.none();
      return e.left;
    }
    if (s.jar !== undefined) {
      const j = book.jars.find((x) => x.jar.id === s.jar);
      if (!j) throw new NotFoundException(problem('savings.noJar'));
      return j.saved(m);
    }
    return book.months.at(-1)!.pool;
  }

  /** Two people who change amounts at once wait for each other instead of counting from the same state. */
  private lock(q: Queryable, householdId: number) {
    return q.query('SELECT id FROM households WHERE id = $1 FOR UPDATE', [householdId]);
  }

  private async own(q: Queryable, householdId: number, envelopeId: number) {
    const [row] = await q.query('SELECT 1 FROM envelopes WHERE id = $1 AND household_id = $2 FOR UPDATE', [
      envelopeId,
      householdId,
    ]);
    if (!row) throw this.none();
  }

  private none() {
    return new NotFoundException(problem('envelopes.noEnvelope'));
  }
  private nameTaken() {
    return new BadRequestException({
      ...problem('envelopes.nameTaken'),
      fields: { name: tr('savings.nameTaken') },
    });
  }

  private async unique<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if ((e as { constraint?: string }).constraint === 'envelopes_household_id_name_key')
        throw this.nameTaken();
      throw e;
    }
  }
}

/** The envelope of every category that has one. */
const categoryMap = (book: Pick<Book, 'rows'>) =>
  new Map(book.rows.flatMap((r) => r.categories.map((c) => [c.id, r.id] as const)));

const isInside = (s: Spent, envelopeOf: Map<number, number>, fixedId: number | null) =>
  s.categoryId !== null && (envelopeOf.has(s.categoryId) || s.categoryId === fixedId);

const paidIn = (payments: Payment[], m: string) =>
  payments.filter((p) => p.paid && p.month === m).reduce((s, p) => s + p.amount, 0);

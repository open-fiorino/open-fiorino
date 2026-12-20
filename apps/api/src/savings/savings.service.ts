import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  Access,
  countedParts,
  countedTx,
  inPln,
  type Member,
  mayWrite,
  type Scope,
  seesCategory,
  seesPersonal,
  Writes,
} from '../common/access.js';
import { monthRange, shiftMonth, today } from '../common/dates.js';
import { day, month } from '../common/zod.js';
import { Db, type Queryable } from '../db/db.service.js';
import { EnvelopesService, forPerson } from '../envelopes/envelopes.service.js';
import {
  BUDGETS,
  guessKind,
  jarStatus,
  type Kind,
  KINDS,
  payFirst,
  type Ratio,
  shares,
  split,
  week52,
  WEEKS,
} from './engine.js';
import { problem, tr } from '../i18n/texts.js';

const money = (what: string) =>
  z
    .number({ error: tr('savings.give', { what }) })
    .positive(tr('savings.giveAboveZero', { what }))
    .max(1e9, tr('common.amountTooLarge'));
const percent = z
  .number({ error: tr('savings.givePercent') })
  .int(tr('savings.wholePercent'))
  .min(0)
  .max(100);

export const DayQuery = z.object({ day: day.optional() });
export const SplitQuery = z.object({ month, day: day.optional() });
export const MethodsPatch = z
  .object({
    budget: z.enum(BUDGETS, { error: tr('savings.pickBudget') }),
    needs: percent,
    wants: percent,
    jars: z.boolean(),
    payFirst: z.boolean(),
    payFirstPercent: z
      .number({ error: tr('savings.givePercent') })
      .int(tr('savings.wholePercent'))
      .min(1)
      .max(90),
    payFirstDay: z
      .number({ error: tr('savings.giveDay') })
      .int(tr('savings.giveDayOfMonth'))
      .min(1)
      .max(31),
    week52: z.boolean(),
    week52Start: day,
    week52Down: z.boolean(),
  })
  .partial();
export const KindBody = z.object({ kind: z.enum(KINDS, { error: tr('savings.pickNeedOrWant') }) });
const jarFields = {
  name: z
    .string({ error: tr('common.giveName') })
    .trim()
    .min(1, tr('common.giveName'))
    .max(40, tr('savings.max40')),
  target: money('cel'),
  monthly: money(tr('savings.amountWord')),
  due: month,
  userId: z
    .number({ error: tr('savings.pickPerson') })
    .int()
    .positive()
    .nullable(),
};
export const NewJar = z.object({
  ...jarFields,
  userId: jarFields.userId.default(null),
  initial: z
    .number({ error: tr('common.giveAmount') })
    .min(0, tr('common.amountNegative'))
    .max(1e9)
    .default(0),
  day: day.optional(),
});
export const JarPatch = z.object(jarFields).partial();
export const Deposit = z.object({
  amount: z
    .number({ error: tr('common.giveAmount') })
    .min(-1e9)
    .max(1e9, tr('common.amountTooLarge'))
    .refine((a) => a !== 0, tr('savings.amountNotZero')),
  date: day,
});
export const PayFirstDone = z.object({ month, done: z.boolean() });
export const WeekDone = z.object({
  week: z.number().int().min(1).max(WEEKS),
  done: z.boolean(),
});
export type MethodsPatch = z.infer<typeof MethodsPatch>;
export type NewJar = z.infer<typeof NewJar>;
export type JarPatch = z.infer<typeof JarPatch>;
export type Deposit = z.infer<typeof Deposit>;

export interface Methods {
  budget: (typeof BUDGETS)[number];
  needs: number;
  wants: number;
  jars: boolean;
  payFirst: boolean;
  payFirstPercent: number;
  payFirstDay: number;
  payFirstDone: string | null;
  week52: boolean;
  week52Start: string | null;
  week52Down: boolean;
  week52Done: number[];
}

const DEFAULTS: Methods = {
  budget: 'envelopes',
  needs: 50,
  wants: 30,
  jars: false,
  payFirst: false,
  payFirstPercent: 20,
  payFirstDay: 10,
  payFirstDone: null,
  week52: false,
  week52Start: null,
  week52Down: false,
  week52Done: [],
};

const COLUMNS: Record<keyof MethodsPatch, string> = {
  budget: 'budget',
  needs: 'needs',
  wants: 'wants',
  jars: 'jars',
  payFirst: 'pay_first',
  payFirstPercent: 'pay_first_percent',
  payFirstDay: 'pay_first_day',
  week52: 'week52',
  week52Start: 'week52_start',
  week52Down: 'week52_down',
};

const SELECT = `budget, needs, wants, jars, pay_first AS "payFirst", pay_first_percent AS "payFirstPercent",
  pay_first_day AS "payFirstDay", to_char(pay_first_done, 'YYYY-MM') AS "payFirstDone", week52,
  week52_start AS "week52Start", week52_down AS "week52Down", week52_done AS "week52Done"`;

const SPENDING = 'NOT t.transfer AND t.amount < 0 AND t.date BETWEEN $2::date AND $3::date';

interface JarRow {
  id: number;
  name: string;
  target: number;
  monthly: number;
  start: string;
  due: string;
  initial: number;
  saved: number;
  savedThisMonth: number;
  userId: number | null;
  person: string | null;
}

/** The household's saving methods: one budget, add-ons, 50/30/20, piggy banks and their reminders. */
@Injectable()
export class SavingsService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly envelopes: EnvelopesService,
  ) {}

  async methods(householdId: number): Promise<Methods> {
    const row = await this.db.one<Methods>(`SELECT ${SELECT} FROM saving_methods WHERE household_id = $1`, [
      householdId,
    ]);
    return row ?? DEFAULTS;
  }

  /** Changes only what is sent. Switching the budget deletes nothing: envelopes and their plans stay. */
  @Writes()
  async update(who: Member, p: MethodsPatch): Promise<Methods> {
    const now = await this.methods(who.householdId);
    if ((p.needs ?? now.needs) + (p.wants ?? now.wants) > 100) {
      throw new BadRequestException({
        message: tr('savings.splitOver100Dot'),
        fields: { wants: tr('savings.splitOver100') },
      });
    }
    if (p.week52 && !p.week52Start && !now.week52Start) {
      throw new BadRequestException({
        message: tr('savings.giveWeeksStart'),
        fields: { week52Start: tr('savings.giveDay') },
      });
    }
    const keys = (Object.keys(p) as (keyof MethodsPatch)[]).filter((k) => p[k] !== undefined);
    const cols = keys.map((k) => COLUMNS[k]);
    const values = keys.map((k) => p[k]);
    if (
      (p.week52Start !== undefined && p.week52Start !== now.week52Start) ||
      (p.week52Down !== undefined && p.week52Down !== now.week52Down)
    ) {
      cols.push('week52_done');
      values.push([] as never);
    }
    await this.db.query(
      `INSERT INTO saving_methods (household_id${cols.map((c) => `, ${c}`).join('')})
       VALUES ($1${cols.map((_, i) => `, $${i + 2}`).join('')})
       ON CONFLICT (household_id) DO ${
         cols.length ? `UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}` : 'NOTHING'
       }`,
      [who.householdId, ...values],
    );
    return this.methods(who.householdId);
  }

  /** Everything the methods page previews, on the household's own data for the month of `day`. */
  async overview(who: Member, d = today()) {
    const scope = await this.access.scope(who);
    const m = d.slice(0, 7);
    const [methods, envelopes, jars, income] = await Promise.all([
      this.methods(who.householdId),
      this.envelopes.month(scope, m),
      this.jars(who, d),
      this.income(scope, m),
    ]);
    const splitNow = await this.split(scope, monthRange(m).from, d, methods);
    return {
      day: d,
      methods,
      envelopes: {
        count: envelopes.envelopes.length,
        hasPlan: envelopes.hasPlan,
        plan: envelopes.totals.plan,
        spent: envelopes.totals.spent,
        left: envelopes.totals.left,
        unassigned: envelopes.totals.unassigned,
      },
      split: splitNow,
      jars: jars.totals,
      payFirst: payFirst(income, methods.payFirstPercent, methods.payFirstDay, d, methods.payFirstDone),
      week52: week52(methods.week52Start ?? d, methods.week52Down, methods.week52Done, d),
    };
  }

  /** What the dashboard shows of the methods: the budget in use, the piggy banks and the reminders. */
  async forDashboard(scope: Scope, d: string) {
    const m = d.slice(0, 7);
    const methods = await this.methods(scope.householdId);
    const [splitNow, jars, income] = await Promise.all([
      methods.budget === '503020' ? this.split(scope, monthRange(m).from, d, methods) : null,
      methods.jars ? this.jars(scope.member, d) : null,
      methods.payFirst ? this.income(scope, m) : 0,
    ]);
    const pay = methods.payFirst
      ? payFirst(income, methods.payFirstPercent, methods.payFirstDay, d, methods.payFirstDone)
      : null;
    const week =
      methods.week52 && methods.week52Start
        ? week52(methods.week52Start, methods.week52Down, methods.week52Done, d)
        : null;
    return {
      budget: methods.budget,
      ratio: { needs: methods.needs, wants: methods.wants },
      addOns: { jars: methods.jars, payFirst: methods.payFirst, week52: methods.week52 },
      split: splitNow,
      jars: jars?.totals ?? null,
      payFirst:
        pay && pay.due && !pay.done && pay.amount > 0
          ? { ...pay, percent: methods.payFirstPercent, month: m }
          : null,
      week52: week && week.week !== null && !week.done ? week : null,
    };
  }

  /** 50/30/20 for one month: the split, every category with its kind, and the saved share of six months. */
  async splitMonth(who: Member, m: string, d = today()) {
    const scope = await this.access.scope(who);
    const { from, to } = monthRange(m);
    const end = to < d ? to : d;
    const first = shiftMonth(m, -5);
    const [methods, cats, months] = await Promise.all([
      this.methods(who.householdId),
      this.categories(scope, from, end),
      this.db.query<{ month: string; income: number; expenses: number }>(
        `SELECT to_char(t.date, 'YYYY-MM') AS month,
                coalesce(sum(${inPln('t', '$4')}) FILTER (WHERE NOT t.transfer AND t.amount > 0), 0) AS income,
                coalesce(sum(-${inPln('t', '$4')}) FILTER (WHERE NOT t.transfer AND t.amount < 0), 0) AS expenses
         FROM ${countedTx('$4')} t WHERE t.account_id = ANY($1::bigint[]) AND t.date BETWEEN $2::date AND $3::date
         GROUP BY 1`,
        [scope.home(), `${first}-01`, end, scope.member.id],
      ),
    ]);
    const income = await this.incomeBetween(scope, from, end);
    return {
      month: m,
      from,
      to: end,
      ratio: { needs: methods.needs, wants: methods.wants },
      active: methods.budget === '503020',
      ...split(income, cats, methods),
      categories: cats,
      months: shares(months, m, d.slice(0, 7)),
    };
  }

  /** 50/30/20 for a period, for the dashboard, the methods page and the year report. */
  async split(scope: Scope, from: string, to: string, ratio: Ratio) {
    const [cats, income] = await Promise.all([
      this.categories(scope, from, to),
      this.incomeBetween(scope, from, to),
    ]);
    return { from, to, ratio: { needs: ratio.needs, wants: ratio.wants }, ...split(income, cats, ratio) };
  }

  @Writes()
  async setKind(who: Member, categoryId: number, kind: Kind): Promise<void> {
    const [row] = await this.db.query(
      `INSERT INTO category_kinds (category_id, kind)
       SELECT id, $3 FROM categories WHERE id = $1 AND household_id = $2 AND ${seesCategory('id', '$4')}
       ON CONFLICT (category_id) DO UPDATE SET kind = excluded.kind RETURNING category_id`,
      [categoryId, who.householdId, kind, who.id],
    );
    if (!row) throw new NotFoundException(problem('common.noCategory'));
  }

  /** The household's categories with the spending of the period and the kind; spending without one last. */
  private async categories(scope: Scope, from: string, to: string) {
    const rows = await this.db.query<{
      id: number | null;
      name: string | null;
      kind: Kind | null;
      spent: number;
    }>(
      `WITH s AS (
         SELECT t.category_id, coalesce(sum(-t.pln), 0) AS spent FROM ${countedParts('$5')} t
         WHERE t.account_id = ANY($1::bigint[]) AND ${SPENDING} GROUP BY t.category_id)
       SELECT c.id, c.name, k.kind, coalesce(s.spent, 0) AS spent
       FROM categories c LEFT JOIN s ON s.category_id = c.id LEFT JOIN category_kinds k ON k.category_id = c.id
       WHERE c.household_id = $4 AND ${seesCategory('c.id', '$5')}
       UNION ALL
       SELECT NULL, NULL, NULL, s.spent FROM s WHERE s.category_id IS NULL
       ORDER BY 4 DESC, 2`,
      [scope.home(), from, to, scope.householdId, scope.member.id],
    );
    return rows.map((r) => ({
      id: r.id,
      name: r.name ?? tr('savings.withoutCategory'),
      kind: r.id === null ? ('want' as const) : (r.kind ?? guessKind(r.name ?? '')),
      guessed: r.id !== null && r.kind === null,
      spent: r.spent,
    }));
  }

  private income(scope: Scope, m: string) {
    const { from, to } = monthRange(m);
    return this.incomeBetween(scope, from, to);
  }

  private async incomeBetween(scope: Scope, from: string, to: string): Promise<number> {
    const row = await this.db.one<{ income: number }>(
      `SELECT coalesce(sum(${inPln('t', '$4')}), 0) AS income FROM ${countedTx('$4')} t
       WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount > 0
         AND t.date BETWEEN $2::date AND $3::date`,
      [scope.home(), from, to, scope.member.id],
    );
    return row?.income ?? 0;
  }

  /** Piggy banks with their status on `day`, biggest goal first. Their money is on the accounts, not in envelopes. */
  async jars(who: Member, d = today()) {
    const m = d.slice(0, 7);
    const rows = await this.db.query<JarRow>(
      `SELECT j.id, j.name, j.target, j.monthly, to_char(j.start, 'YYYY-MM') AS start,
              to_char(j.due, 'YYYY-MM') AS due, j.initial, j.user_id AS "userId", u.name AS person,
              j.initial + coalesce(sum(d.amount) FILTER (WHERE d.date <= $3::date), 0) AS saved,
              coalesce(sum(d.amount) FILTER (WHERE d.date BETWEEN $2::date AND $3::date), 0) AS "savedThisMonth"
       FROM jars j LEFT JOIN jar_deposits d ON d.jar_id = j.id LEFT JOIN users u ON u.id = j.user_id
       WHERE j.household_id = $1 AND ${seesPersonal('j.user_id', who)}
       GROUP BY j.id, u.name ORDER BY j.due, j.name`,
      [who.householdId, `${m}-01`, d],
    );
    const items = rows.map((r) => ({ ...r, ...jarStatus(r, d), canChange: mayWrite(who) }));
    const cents = (f: (j: JarRow) => number) => items.reduce((s, j) => s + Math.round(f(j) * 100), 0) / 100;
    return {
      day: d,
      items,
      totals: {
        count: items.length,
        saved: cents((j) => j.saved),
        target: cents((j) => j.target),
        monthly: cents((j) => j.monthly),
        late: items.filter((j) => j.late > 0 || j.overdue).length,
      },
    };
  }

  @Writes()
  async createJar(who: Member, j: NewJar) {
    const start = (j.day ?? today()).slice(0, 7);
    if (j.due < start) {
      throw new BadRequestException({
        message: tr('savings.dueInPastDot'),
        fields: { due: tr('savings.pickLaterMonth') },
      });
    }
    await forPerson(this.db, who.householdId, j.userId);
    const [row] = await this.unique(() =>
      this.db.query<{ id: number }>(
        `INSERT INTO jars (household_id, name, target, monthly, start, due, initial, user_id, created_by)
         VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, $8, $9) RETURNING id`,
        [
          who.householdId,
          j.name,
          j.target,
          j.monthly,
          `${start}-01`,
          `${j.due}-01`,
          j.initial,
          j.userId,
          who.id,
        ],
      ),
    );
    return { id: row.id };
  }

  @Writes()
  async updateJar(who: Member, id: number, p: JarPatch): Promise<void> {
    await this.db.tx(async (q) => {
      const jar = await this.own(q, who.householdId, id);
      if (p.due && p.due < jar.start) {
        throw new BadRequestException({
          message: tr('savings.dueBeforeStart'),
          fields: { due: tr('savings.pickLaterMonth') },
        });
      }
      await this.unique(() =>
        q.query(
          `UPDATE jars SET name = coalesce($2, name), target = coalesce($3, target),
                  monthly = coalesce($4, monthly), due = coalesce($5::date, due) WHERE id = $1`,
          [id, p.name ?? null, p.target ?? null, p.monthly ?? null, p.due ? `${p.due}-01` : null],
        ),
      );
      if (p.userId !== undefined) {
        await forPerson(q, who.householdId, p.userId);
        await q.query('UPDATE jars SET user_id = $2 WHERE id = $1', [id, p.userId]);
      }
    });
  }

  @Writes()
  async removeJar(who: Member, id: number): Promise<void> {
    const [row] = await this.db.query('DELETE FROM jars WHERE id = $1 AND household_id = $2 RETURNING id', [
      id,
      who.householdId,
    ]);
    if (!row) throw new NotFoundException(problem('savings.noJar'));
  }

  /** A deposit (positive) or a withdrawal (negative); the jar never goes below zero. */
  @Writes()
  async deposit(who: Member, id: number, d: Deposit): Promise<void> {
    await this.db.tx(async (q) => {
      const jar = await this.own(q, who.householdId, id);
      if (Math.round((jar.saved + d.amount) * 100) < 0) {
        throw new BadRequestException({
          message: tr('savings.notEnoughDot'),
          fields: { amount: tr('savings.notEnough') },
        });
      }
      await q.query(
        'INSERT INTO jar_deposits (jar_id, date, amount, user_id) VALUES ($1, $2::date, $3, $4)',
        [id, d.date, d.amount, who.id],
      );
    });
  }

  @Writes()
  async payFirstDone(who: Member, m: string, done: boolean): Promise<void> {
    await this.update(who, {});
    await this.db.query(
      `UPDATE saving_methods SET pay_first_done = CASE WHEN $3 THEN $2::date
         WHEN pay_first_done = $2::date THEN NULL ELSE pay_first_done END WHERE household_id = $1`,
      [who.householdId, `${m}-01`, done],
    );
  }

  @Writes()
  async weekDone(who: Member, week: number, done: boolean): Promise<void> {
    await this.update(who, {});
    await this.db.query(
      `UPDATE saving_methods SET week52_done = CASE WHEN $3 THEN
         (SELECT array_agg(DISTINCT w ORDER BY w) FROM unnest(week52_done || $2::smallint) AS w)
         ELSE array_remove(week52_done, $2::smallint) END WHERE household_id = $1`,
      [who.householdId, week, done],
    );
  }

  private async own(q: Queryable, householdId: number, id: number) {
    const [row] = await q.query<{ start: string; saved: number }>(
      `SELECT to_char(j.start, 'YYYY-MM') AS start,
              j.initial + coalesce((SELECT sum(amount) FROM jar_deposits WHERE jar_id = j.id), 0) AS saved
       FROM jars j WHERE j.id = $1 AND j.household_id = $2 FOR UPDATE`,
      [id, householdId],
    );
    if (!row) throw new NotFoundException(problem('savings.noJar'));
    return row;
  }

  private async unique<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if ((e as { constraint?: string }).constraint === 'jars_household_id_name_key') {
        throw new BadRequestException({
          message: tr('savings.nameTakenDot'),
          fields: { name: tr('savings.nameTaken') },
        });
      }
      throw e;
    }
  }
}

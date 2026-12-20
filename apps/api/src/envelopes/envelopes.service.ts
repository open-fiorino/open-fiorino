import { monthRange, shiftMonth } from '../common/dates.js';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  Access,
  countedParts,
  countedTx,
  inPln,
  maybeDuplicate,
  type Member,
  type Scope,
  seenTx,
  seesCategory,
  seesPersonal,
  Writes,
} from '../common/access.js';
import { personalLines } from '../bank/engine.js';
import { householdOthers } from '../bank/privacy.service.js';
import { Db, type Queryable } from '../db/db.service.js';
import {
  cover,
  distribute,
  GROUPS,
  movePlan,
  nextMonth,
  overspend,
  propose,
  type PlanChange,
  type MonthRow,
  type Shift,
  summarize,
  undoNext,
  unplanned,
} from './engine.js';
import { sumMoney } from '../common/money.js';
import { month } from '../common/zod.js';
import { problem, tr } from '../i18n/texts.js';

const name = z
  .string({ error: tr('common.giveName') })
  .trim()
  .min(1, tr('common.giveName'))
  .max(40, tr('envelopes.max40'));
const group = z.enum(GROUPS, { error: tr('envelopes.pickGroup') });
const plan = z
  .number({ error: tr('envelopes.givePlan') })
  .min(0, tr('envelopes.planNegative'))
  .max(1e9, tr('common.amountTooLarge'));
const ids = z.array(z.number().int().positive()).max(100);
const userId = z
  .number({ error: tr('envelopes.pickPerson') })
  .int()
  .positive()
  .nullable();
const amount = z
  .number({ error: tr('common.giveAmount') })
  .positive(tr('envelopes.amountAboveZero'))
  .max(1e9);
const shifts = z.array(z.object({ id: z.number().int().positive(), amount })).max(100);

export const MonthQuery = z.object({ month });
export const NewEnvelope = z.object({
  month,
  name,
  group,
  plan,
  categoryIds: ids.default([]),
  userId: userId.default(null),
  buffer: z.boolean().default(false),
});
export const EnvelopePatch = z
  .object({ name, group, categoryIds: ids, plan, month, userId, buffer: z.boolean() })
  .partial()
  .refine((p) => p.plan === undefined || p.month !== undefined, tr('envelopes.givePlanMonth'));
export const Start = z.object({
  month,
  items: z
    .array(z.object({ categoryId: z.number().int().positive(), name, group, plan }))
    .min(1, tr('envelopes.pickSomeEnvelope'))
    .max(50),
});
export const Move = z.object({
  month,
  from: z
    .number({ error: tr('envelopes.pickEnvelope') })
    .int()
    .positive(),
  to: z.number().int().positive(),
  amount: z
    .number({ error: tr('common.giveAmount') })
    .positive(tr('envelopes.amountAboveZero'))
    .max(1e9),
});
export const Cover = z.object({
  month,
  /** One envelope and how much it needs, e.g. for a bill; without it every envelope over plan. */
  id: z.number().int().positive().optional(),
  amount: amount.optional(),
});
export const Uncover = z.object({ month, moves: shifts.min(1, tr('envelopes.nothingToUndo')) });
export const Distribute = z.object({
  month,
  items: z.array(z.object({ id: z.number().int().positive(), amount: z.number().min(0).max(1e9) })).max(100),
});
export const Next = z.object({
  month,
  plans: z.array(z.object({ id: z.number().int().positive(), plan })).max(100),
  rest: z.enum(['buffer', 'keep'], { error: tr('envelopes.pickRest') }),
});
export const UndoNext = z.object({ id: z.number().int().positive() });
export type NewEnvelope = z.infer<typeof NewEnvelope>;
export type EnvelopePatch = z.infer<typeof EnvelopePatch>;
export type Start = z.infer<typeof Start>;
export type Move = z.infer<typeof Move>;
export type Cover = z.infer<typeof Cover>;
export type Uncover = z.infer<typeof Uncover>;
export type Distribute = z.infer<typeof Distribute>;
export type Next = z.infer<typeof Next>;
export type UndoNext = z.infer<typeof UndoNext>;

/** The person an envelope or jar is for must live in the same household; null is the whole household. */
export async function forPerson(q: Queryable, householdId: number, userId: number | null) {
  if (userId === null) return;
  const [row] = await q.query('SELECT 1 FROM users WHERE id = $1 AND household_id = $2', [
    userId,
    householdId,
  ]);
  if (!row) throw new NotFoundException(problem('common.noPerson'));
}

const SPENDING = `NOT t.transfer AND t.amount < 0 AND t.date BETWEEN $2::date AND $3::date`;

/** The Buffer carries over by itself: a month without its row starts with the latest earlier plan ($2: the month). */
const CARRY = `SELECT x.amount FROM envelope_plans x WHERE x.envelope_id = e.id AND x.month < $2::date
               ORDER BY x.month DESC LIMIT 1`;

const sum = (xs: { amount: number }[]) => sumMoney(xs.map((x) => x.amount));

interface Row {
  id: number;
  name: string;
  group: (typeof GROUPS)[number];
  plan: number;
  planned: boolean;
  carried: number;
  buffer: boolean;
  userId: number | null;
  person: string | null;
  categories: { id: number; name: string }[];
}

@Injectable()
export class EnvelopesService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
  ) {}

  /**
   * Plan, spending and what is left per envelope in a month, plus spending outside every envelope.
   * Envelopes are the household's; spending counts only accounts the member sees in full.
   */
  async month(who: Member | Scope, m: string) {
    const scope = 'member' in who ? who : await this.access.scope(who);
    const householdId = scope.householdId;
    const { from, to } = monthRange(m);
    const all = await this.db.query<Row>(
      `SELECT e.id, e.name, e.grp AS "group", coalesce(p.amount, prev.amount, 0) AS plan,
              p.amount IS NOT NULL AS planned, coalesce(p.carried, prev.amount, 0) AS carried, e.buffer,
              e.user_id AS "userId", u.name AS person,
              coalesce((SELECT json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.name)
                        FROM envelope_categories ec JOIN categories c ON c.id = ec.category_id
                        WHERE ec.envelope_id = e.id), '[]') AS categories
       FROM envelopes e LEFT JOIN envelope_plans p ON p.envelope_id = e.id AND p.month = $2::date
       LEFT JOIN LATERAL (${CARRY}) prev ON e.buffer
       LEFT JOIN users u ON u.id = e.user_id
       WHERE e.household_id = $1 AND ${seesPersonal('e.user_id', scope.member)} ORDER BY e.name, e.id`,
      [householdId, from],
    );
    const bufferRow = all.find((r) => r.buffer);
    const [spending, others, duplicates, budget] = await Promise.all([
      this.spending(this.db, scope, from, to),
      householdOthers(this.db, scope.member),
      this.duplicates(scope, from, to),
      bufferRow ? this.budget(this.db, householdId) : null,
    ]);
    const withBuffer = budget === 'envelopes' ? bufferRow : undefined;
    const rows = all.filter((r) => !r.buffer);
    const outside = spending.get(null) ?? { spent: 0, count: 0 };
    const personal = personalLines(
      others,
      [...spending.personal].map(([userId, amount]) => ({ userId, amount })),
    );
    const { envelopes, totals } = summarize(
      rows.map((r) => ({ id: r.id, plan: r.plan, spent: spending.get(r.id)?.spent ?? 0 })),
      outside.spent,
      personal.reduce((s, p) => s + p.amount, 0),
    );
    const [prev] = await this.db.query(
      `SELECT 1 FROM envelope_plans p JOIN envelopes e ON e.id = p.envelope_id
       WHERE e.household_id = $1 AND p.month = $2::date AND NOT e.buffer
         AND ${seesPersonal('e.user_id', scope.member)} LIMIT 1`,
      [householdId, `${shiftMonth(m, -1)}-01`],
    );
    return {
      month: m,
      from,
      to,
      hasPlan: rows.some((r) => r.planned),
      previousHasPlan: !!prev,
      envelopes: rows.map((r, i) => ({
        ...envelopes[i],
        name: r.name,
        group: r.group,
        userId: r.userId,
        person: r.person,
        categories: r.categories,
        count: spending.get(r.id)?.count ?? 0,
      })),
      unassigned: { amount: totals.unassigned, count: outside.count },
      personal,
      totals,
      noRate: [...spending.values()].reduce((n, r) => n + r.noRate, 0),
      duplicates,
      ...(withBuffer
        ? await this.bufferView(scope, all, withBuffer, envelopes, from, to)
        : { buffer: null, inflow: null }),
    };
  }

  /** The Buffer and the month's income not in any envelope, both outside "Do wydania". */
  private async bufferView(
    scope: Scope,
    all: Row[],
    b: Row,
    envelopes: ReturnType<typeof summarize>['envelopes'],
    from: string,
    to: string,
  ) {
    const income = await this.income(this.db, scope, from, to);
    const deficit = sum(overspend(envelopes));
    return {
      buffer: { id: b.id, name: b.name, plan: b.plan, left: b.plan, carried: b.carried, deficit },
      inflow: { income, free: Math.max(0, unplanned(income, all)) },
    };
  }

  /** The budget method of the household; the Buffer works only with envelopes. */
  private async budget(q: Queryable, householdId: number): Promise<string> {
    const [row] = await q.query<{ budget: string }>(
      'SELECT budget FROM saving_methods WHERE household_id = $1',
      [householdId],
    );
    return row?.budget ?? 'envelopes';
  }

  /** Income of a period from home accounts seen in full, as 50/30/20 counts it. */
  private async income(q: Queryable, scope: Scope, from: string, to: string): Promise<number> {
    const [row] = await q.query<{ income: number }>(
      `SELECT coalesce(sum(${inPln('t', '$4')}), 0) AS income FROM ${countedTx('$4')} t
       WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount > 0
         AND t.date BETWEEN $2::date AND $3::date`,
      [scope.home(), from, to, scope.member.id],
    );
    return row?.income ?? 0;
  }

  /** Expenses of the period left out as possible duplicates until the person decides. */
  private async duplicates(scope: Scope, from: string, to: string) {
    const row = await this.db.one<{ n: number }>(
      `SELECT count(*) AS n FROM ${seenTx('$4')} t
       WHERE t.account_id = ANY($1::bigint[]) AND ${SPENDING} AND ${maybeDuplicate('t.id', '$4')}`,
      [scope.home(), from, to, scope.member.id],
    );
    return Number(row?.n ?? 0);
  }

  /** Starting envelopes from the average of the 3 months before `m`, for categories without one. */
  async proposal(who: Member, m: string) {
    const scope = await this.access.scope(who);
    const first = shiftMonth(m, -3);
    const last = shiftMonth(m, -1);
    const spending = await this.db.query<{ categoryId: number; name: string; spent: number }>(
      `SELECT c.id AS "categoryId", c.name, coalesce(sum(-t.pln), 0) AS spent
       FROM ${countedParts('$4')} t JOIN categories c ON c.id = t.category_id
       WHERE t.account_id = ANY($1::bigint[]) AND ${SPENDING}
         AND NOT EXISTS (SELECT 1 FROM envelope_categories ec WHERE ec.category_id = c.id)
       GROUP BY c.id, c.name`,
      [scope.home(), monthRange(first).from, monthRange(last).to, scope.member.id],
    );
    return { from: first, to: last, items: propose(spending, 3) };
  }

  @Writes()
  create(who: Member, e: NewEnvelope) {
    return this.db.tx((q) => this.insert(q, who, e));
  }

  /** Accepts the proposal: one envelope per picked category. */
  @Writes()
  start(who: Member, s: Start) {
    return this.db.tx(async (q) => {
      for (const i of s.items) {
        await this.insert(q, who, {
          month: s.month,
          name: i.name,
          group: i.group,
          plan: i.plan,
          categoryIds: [i.categoryId],
          userId: null,
          buffer: false,
        });
      }
      return { created: s.items.length };
    });
  }

  @Writes()
  update(who: Member, id: number, p: EnvelopePatch): Promise<void> {
    return this.db.tx(async (q) => {
      await this.own(q, who.householdId, id);
      if (p.name !== undefined || p.group !== undefined) {
        await this.unique(() =>
          q.query('UPDATE envelopes SET name = coalesce($2, name), grp = coalesce($3, grp) WHERE id = $1', [
            id,
            p.name ?? null,
            p.group ?? null,
          ]),
        );
      }
      if (p.userId !== undefined) {
        await forPerson(q, who.householdId, p.userId);
        await q.query('UPDATE envelopes SET user_id = $2 WHERE id = $1', [id, p.userId]);
      }
      if (p.buffer !== undefined) {
        await this.unique(() => q.query('UPDATE envelopes SET buffer = $2 WHERE id = $1', [id, p.buffer]));
      }
      if (p.categoryIds) await this.assign(q, who, id, p.categoryIds);
      await this.bufferWithoutCategories(q, id);
      if (p.plan !== undefined && p.month) await this.setPlan(q, id, p.month, p.plan);
    });
  }

  @Writes()
  async remove(who: Member, id: number): Promise<void> {
    const [row] = await this.db.query(
      'DELETE FROM envelopes WHERE id = $1 AND household_id = $2 RETURNING id',
      [id, who.householdId],
    );
    if (!row) throw new NotFoundException(problem('envelopes.noEnvelope'));
  }

  /** "Top up from …": plan goes from one envelope to another, the month total stays the same. */
  @Writes()
  async move(who: Member, m: Move, dryRun = false) {
    const scope = await this.access.scope(who);
    return this.db.tx(async (q) => {
      const rows = await this.plans(q, scope, m.month);
      const source = rows.find((r) => r.id === m.from);
      const target = rows.find((r) => r.id === m.to);
      if (!source || !target) throw new NotFoundException(problem('envelopes.noEnvelope'));
      const r = movePlan(source, target, m.amount);
      if ('error' in r) throw new BadRequestException(r.error);
      await this.setPlan(q, source.id, m.month, r.from);
      await this.setPlan(q, target.id, m.month, r.to);
      return r;
    }, dryRun);
  }

  /**
   * "Top up from the Buffer": plan moves from the Buffer to envelopes over plan (or one envelope that needs an amount),
   * by the same move as between envelopes. Gives at most what the Buffer has, so it never goes below zero.
   */
  @Writes()
  async cover(who: Member, c: Cover) {
    const scope = await this.access.scope(who);
    return this.db.tx(async (q) => {
      const rows = await this.plans(q, scope, c.month);
      const buffer = await this.bufferOf(q, who.householdId, rows);
      let wanted: Shift[];
      if (c.id !== undefined) {
        const target = rows.find((r) => r.id === c.id && !r.buffer);
        if (!target) throw new NotFoundException(problem('envelopes.noEnvelope'));
        wanted = [{ id: target.id, amount: c.amount ?? Math.max(0, -target.left) }];
      } else {
        wanted = overspend(rows.filter((r) => !r.buffer));
      }
      if (!wanted.some((w) => w.amount > 0))
        throw new BadRequestException(problem('envelopes.nothingOverPlan'));
      const moves = cover(wanted, buffer.left);
      if (!moves.length) throw new BadRequestException(problem('envelopes.bufferEmpty'));
      let from = buffer;
      for (const m of moves) {
        const target = rows.find((r) => r.id === m.id)!;
        const r = movePlan(from, target, m.amount);
        if ('error' in r) throw new BadRequestException(r.error);
        await this.setPlan(q, target.id, c.month, r.to);
        from = { ...from, plan: r.from };
      }
      await this.setPlan(q, buffer.id, c.month, from.plan);
      return { moves, total: sum(moves), left: sum([{ amount: from.plan }, { amount: -buffer.spent }]) };
    });
  }

  /** "Undo" after "Top up from the Buffer": the same moves back, so the plans are exactly as before. */
  @Writes()
  async uncover(who: Member, u: Uncover) {
    const scope = await this.access.scope(who);
    return this.db.tx(async (q) => {
      const rows = await this.plans(q, scope, u.month);
      const buffer = await this.bufferOf(q, who.householdId, rows);
      let to = buffer;
      for (const m of u.moves) {
        const source = rows.find((r) => r.id === m.id && !r.buffer);
        if (!source) throw new NotFoundException(problem('envelopes.noEnvelope'));
        const r = movePlan(source, to, m.amount, 'plan');
        if ('error' in r) throw new BadRequestException(r.error);
        await this.setPlan(q, source.id, u.month, r.from);
        to = { ...to, plan: r.to };
      }
      await this.setPlan(q, buffer.id, u.month, to.plan);
      return { left: sum([{ amount: to.plan }, { amount: -buffer.spent }]) };
    });
  }

  /** Income without an envelope goes to the plans of the picked envelopes; the rest stays visible. */
  @Writes()
  async distribute(who: Member, d: Distribute) {
    const scope = await this.access.scope(who);
    return this.db.tx(async (q) => {
      const rows = await this.plans(q, scope, d.month);
      await this.bufferOf(q, who.householdId, rows);
      const { from, to } = monthRange(d.month);
      const free = unplanned(await this.income(q, scope, from, to), rows);
      const items = d.items.filter((i) => i.amount > 0);
      const targets = items.map((i) => rows.find((x) => x.id === i.id));
      if (targets.some((t) => !t)) throw new NotFoundException(problem('envelopes.noEnvelope'));
      const r = distribute(free, items);
      if ('error' in r) throw new BadRequestException(r.error);
      for (const [n, i] of items.entries()) {
        await this.setPlan(q, i.id, d.month, sum([{ amount: targets[n]!.plan }, i]));
      }
      return r;
    });
  }

  /**
   * The plan of the month after `month`: the given plans, and the rest of `month` stays in the envelopes
   * or goes to the Buffer. The Buffer carries over whole. Overwrites a plan the next month already has.
   */
  @Writes()
  async next(who: Member, n: Next) {
    const scope = await this.access.scope(who);
    return this.db.tx(async (q) => {
      const rows = await this.plans(q, scope, n.month);
      const buffer = await this.bufferOf(q, who.householdId, rows);
      const plan = new Map(n.plans.map((p) => [p.id, p.plan]));
      if (n.plans.some((p) => !rows.some((r) => r.id === p.id && !r.buffer)))
        throw new NotFoundException(problem('envelopes.noEnvelope'));
      const out = nextMonth(
        rows.filter((r) => !r.buffer).map((r) => ({ ...r, next: plan.get(r.id) ?? r.plan })),
        buffer,
        n.rest,
      );
      const m = shiftMonth(n.month, 1);
      const before = await this.rowsOf(q, who.householdId, m);
      for (const r of out) {
        await q.query(
          `INSERT INTO envelope_plans (envelope_id, month, amount, carried) VALUES ($1, $2::date, $3, $4)
           ON CONFLICT (envelope_id, month) DO UPDATE SET amount = excluded.amount, carried = excluded.carried`,
          [r.id, `${m}-01`, r.amount, r.carried],
        );
      }
      const changes: PlanChange[] = out.map((r) => ({
        id: r.id,
        before: before.get(r.id) ?? null,
        after: { amount: r.amount, carried: r.carried },
      }));
      const [undo] = await q.query<{ id: number }>(
        `INSERT INTO envelope_next_undo (household_id, month, changes) VALUES ($1, $2::date, $3::jsonb)
         ON CONFLICT (household_id) DO UPDATE SET id = DEFAULT, month = excluded.month, changes = excluded.changes,
           created_at = now()
         RETURNING id`,
        [who.householdId, `${m}-01`, JSON.stringify(changes)],
      );
      return {
        month: m,
        plan: sum(out.filter((r) => r.id !== buffer.id)),
        buffer: out.find((r) => r.id === buffer.id)!.amount,
        undo: undo.id,
      };
    });
  }

  /**
   * "Undo" after "Plan na …": the month's plans and carried parts as they were, rows that were not there
   * removed. When anyone changed one of them since then, nothing is put back.
   */
  @Writes()
  undoNext(who: Member, u: UndoNext) {
    return this.db.tx(async (q) => {
      await q.query('SELECT id FROM envelopes WHERE household_id = $1 ORDER BY id FOR UPDATE', [
        who.householdId,
      ]);
      const [saved] = await q.query<{ month: string; changes: PlanChange[] }>(
        `SELECT to_char(month, 'YYYY-MM') AS month, changes FROM envelope_next_undo
         WHERE id = $1 AND household_id = $2 FOR UPDATE`,
        [u.id, who.householdId],
      );
      if (!saved) throw new NotFoundException(problem('envelopes.planUndoTooLate'));
      const r = undoNext(saved.changes, await this.rowsOf(q, who.householdId, saved.month));
      if ('changed' in r) {
        const names = await q.query<{ name: string }>(
          'SELECT name FROM envelopes WHERE id = ANY($1::bigint[]) ORDER BY name',
          [r.changed],
        );
        const which = names.length ? `: ${names.map((x) => x.name).join(', ')}` : '';
        throw new ConflictException(problem('envelopes.planChangedSince', { which }));
      }
      for (const { id, row } of r.restore) {
        if (row) {
          await q.query(
            `UPDATE envelope_plans SET amount = $3, carried = $4 WHERE envelope_id = $1 AND month = $2::date`,
            [id, `${saved.month}-01`, row.amount, row.carried],
          );
        } else {
          await q.query('DELETE FROM envelope_plans WHERE envelope_id = $1 AND month = $2::date', [
            id,
            `${saved.month}-01`,
          ]);
        }
      }
      await q.query('DELETE FROM envelope_next_undo WHERE id = $1', [u.id]);
      return { month: saved.month };
    });
  }

  /** The rows of the household's envelopes in a month, by envelope. */
  private async rowsOf(q: Queryable, householdId: number, m: string) {
    const rows = await q.query<MonthRow & { id: number }>(
      `SELECT p.envelope_id AS id, p.amount, p.carried FROM envelope_plans p JOIN envelopes e ON e.id = p.envelope_id
       WHERE e.household_id = $1 AND p.month = $2::date`,
      [householdId, `${m}-01`],
    );
    return new Map(rows.map((r) => [r.id, { amount: r.amount, carried: r.carried }]));
  }

  /**
   * Plan, carried part and what is left per envelope of the household in a month, read after locking them all
   * in one order, so two writers wait for each other instead of reading the same plan.
   */
  private async plans(q: Queryable, scope: Scope, m: string) {
    await q.query('SELECT id FROM envelopes WHERE household_id = $1 ORDER BY id FOR UPDATE', [
      scope.householdId,
    ]);
    const { from, to } = monthRange(m);
    const rows = await q.query<{ id: number; name: string; buffer: boolean; plan: number; carried: number }>(
      `SELECT e.id, e.name, e.buffer, coalesce(p.amount, prev.amount, 0) AS plan,
              coalesce(p.carried, prev.amount, 0) AS carried
       FROM envelopes e LEFT JOIN envelope_plans p ON p.envelope_id = e.id AND p.month = $2::date
       LEFT JOIN LATERAL (${CARRY}) prev ON e.buffer
       WHERE e.household_id = $1 ORDER BY e.name, e.id`,
      [scope.householdId, from],
    );
    const spending = await this.spending(q, scope, from, to);
    const { envelopes } = summarize(
      rows.map((r) => ({ id: r.id, plan: r.plan, spent: spending.get(r.id)?.spent ?? 0 })),
      0,
    );
    return rows.map((r, i) => ({ ...r, ...envelopes[i] }));
  }

  /** The Buffer among the month's plans; it works only with the envelopes method. */
  private async bufferOf<T extends { buffer: boolean }>(q: Queryable, householdId: number, rows: T[]) {
    const b = rows.find((r) => r.buffer);
    if (!b) throw new BadRequestException(problem('envelopes.noBuffer'));
    if ((await this.budget(q, householdId)) !== 'envelopes')
      throw new BadRequestException(problem('envelopes.bufferOnlyWithEnvelopes'));
    return b;
  }

  /** The previous month's plan, envelope by envelope. */
  @Writes()
  async copy(who: Member, m: string) {
    const rows = await this.db.query(
      `INSERT INTO envelope_plans (envelope_id, month, amount)
       SELECT p.envelope_id, $2::date, p.amount FROM envelope_plans p JOIN envelopes e ON e.id = p.envelope_id
       WHERE e.household_id = $1 AND p.month = $3::date AND NOT e.buffer
       ON CONFLICT (envelope_id, month) DO UPDATE SET amount = excluded.amount RETURNING envelope_id`,
      [who.householdId, `${m}-01`, `${shiftMonth(m, -1)}-01`],
    );
    if (!rows.length) throw new BadRequestException(problem('envelopes.noPreviousPlan'));
    return { copied: rows.length };
  }

  private async insert(q: Queryable, who: Member, e: NewEnvelope) {
    const { householdId } = who;
    await forPerson(q, householdId, e.userId);
    const [row] = await this.unique(() =>
      q.query<{ id: number }>(
        `INSERT INTO envelopes (household_id, name, grp, user_id, buffer) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [householdId, e.name, e.group, e.userId, e.buffer],
      ),
    );
    await this.assign(q, who, row.id, e.categoryIds);
    await this.bufferWithoutCategories(q, row.id);
    await this.setPlan(q, row.id, e.month, e.plan);
    return { id: row.id };
  }

  /**
   * Spending of a period by envelope from home accounts seen in full; `null` is spending outside every envelope.
   * Purchases hidden from the member count only in `personal`, by the person who hid them.
   */
  private async spending(q: Queryable, scope: Scope, from: string, to: string) {
    const rows = await q.query<{
      envelopeId: number | null;
      hiddenBy: number | null;
      spent: number;
      count: number;
      noRate: number;
    }>(
      `SELECT ec.envelope_id AS "envelopeId", t.hidden_by AS "hiddenBy",
              coalesce(sum(-t.pln), 0) AS spent, count(DISTINCT t.tx_id) AS count,
              count(DISTINCT t.tx_id) FILTER (WHERE t.pln IS NULL) AS "noRate"
       FROM ${countedParts('$4')} t LEFT JOIN envelope_categories ec ON ec.category_id = t.category_id
       WHERE t.account_id = ANY($1::bigint[]) AND ${SPENDING} GROUP BY 1, 2`,
      [scope.home(), from, to, scope.member.id],
    );
    const personal = new Map(
      rows.filter((r) => r.hiddenBy !== null).map((r) => [Number(r.hiddenBy), Number(r.spent)]),
    );
    return Object.assign(new Map(rows.filter((r) => r.hiddenBy === null).map((r) => [r.envelopeId, r])), {
      personal,
    });
  }

  /** Sets the categories of an envelope. A category belongs to at most one envelope. */
  private async assign(q: Queryable, who: Member, id: number, categoryIds: number[]) {
    const wanted = [...new Set(categoryIds)];
    const found = await q.query<{ id: number; name: string; envelopeId: number | null; envelope: string }>(
      `SELECT c.id, c.name, ec.envelope_id AS "envelopeId", e.name AS envelope FROM categories c
       LEFT JOIN envelope_categories ec ON ec.category_id = c.id LEFT JOIN envelopes e ON e.id = ec.envelope_id
       WHERE c.household_id = $1 AND c.id = ANY($2::bigint[]) AND ${seesCategory('c.id', '$3')}`,
      [who.householdId, wanted, who.id],
    );
    if (found.length !== wanted.length) throw new NotFoundException(problem('common.noCategory'));
    const taken = found.find((c) => c.envelopeId !== null && c.envelopeId !== id);
    if (taken) {
      throw new BadRequestException(
        problem('envelopes.categoryTaken', { name: taken.name, envelope: taken.envelope }),
      );
    }
    await q.query('DELETE FROM envelope_categories WHERE envelope_id = $1', [id]);
    await q.query(
      `INSERT INTO envelope_categories (category_id, envelope_id) SELECT c, $2 FROM unnest($1::bigint[]) AS c`,
      [wanted, id],
    );
  }

  /** A new month row of the Buffer keeps what it carried over; the carried part never changes here. */
  private setPlan(q: Queryable, id: number, m: string, amount: number) {
    return q.query(
      `INSERT INTO envelope_plans (envelope_id, month, amount, carried)
       SELECT e.id, $2::date, $3, CASE WHEN e.buffer THEN coalesce((${CARRY}), 0) ELSE 0 END
       FROM envelopes e WHERE e.id = $1
       ON CONFLICT (envelope_id, month) DO UPDATE SET amount = excluded.amount`,
      [id, `${m}-01`, amount],
    );
  }

  /** Spending never counts to the Buffer: it is a reserve, not a plan of expenses. */
  private async bufferWithoutCategories(q: Queryable, id: number) {
    const [row] = await q.query(
      `SELECT 1 FROM envelopes e JOIN envelope_categories ec ON ec.envelope_id = e.id WHERE e.id = $1 AND e.buffer`,
      [id],
    );
    if (row) throw new BadRequestException(problem('envelopes.bufferNoCategories'));
  }

  private async own(q: Queryable, householdId: number, id: number) {
    const [row] = await q.query('SELECT 1 FROM envelopes WHERE id = $1 AND household_id = $2 FOR UPDATE', [
      id,
      householdId,
    ]);
    if (!row) throw new NotFoundException(problem('envelopes.noEnvelope'));
  }

  private async unique<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if ((e as { constraint?: string }).constraint === 'envelopes_household_id_name_key')
        throw new BadRequestException(problem('envelopes.nameTaken'));
      if ((e as { constraint?: string }).constraint === 'envelopes_one_buffer')
        throw new BadRequestException(problem('envelopes.oneBuffer'));
      throw e;
    }
  }
}

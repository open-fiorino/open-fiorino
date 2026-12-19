import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  Access,
  countedParts,
  maybeDuplicate,
  type Member,
  type Scope,
  seenTx,
  seesPersonal,
  Writes,
} from '../common/access.js';
import { personalLines } from '../bank/engine.js';
import { householdOthers } from '../bank/privacy.service.js';
import { Db, type Queryable } from '../db/db.service.js';
import { addMonths, GROUPS, monthRange, movePlan, propose, summarize } from './engine.js';

const month = z
  .string({ error: 'Podaj miesiąc' })
  .regex(/^(19|20|21)\d\d-(0[1-9]|1[0-2])$/, 'Podaj miesiąc jako RRRR-MM');
const name = z.string({ error: 'Podaj nazwę' }).trim().min(1, 'Podaj nazwę').max(40, 'Najwyżej 40 znaków');
const group = z.enum(GROUPS, { error: 'Wybierz grupę' });
const plan = z
  .number({ error: 'Podaj plan' })
  .min(0, 'Plan nie może być ujemny')
  .max(1e9, 'To za duża kwota');
const ids = z.array(z.number().int().positive()).max(100);
const userId = z.number({ error: 'Wybierz osobę' }).int().positive().nullable();

export const MonthQuery = z.object({ month });
export const NewEnvelope = z.object({
  month,
  name,
  group,
  plan,
  categoryIds: ids.default([]),
  userId: userId.default(null),
});
export const EnvelopePatch = z
  .object({ name, group, categoryIds: ids, plan, month, userId })
  .partial()
  .refine((p) => p.plan === undefined || p.month !== undefined, 'Podaj miesiąc planu');
export const Start = z.object({
  month,
  items: z
    .array(z.object({ categoryId: z.number().int().positive(), name, group, plan }))
    .min(1, 'Wybierz co najmniej jedną kopertę')
    .max(50),
});
export const Move = z.object({
  month,
  from: z.number({ error: 'Wybierz kopertę' }).int().positive(),
  to: z.number().int().positive(),
  amount: z.number({ error: 'Podaj kwotę' }).positive('Podaj kwotę większą od zera').max(1e9),
});
export type NewEnvelope = z.infer<typeof NewEnvelope>;
export type EnvelopePatch = z.infer<typeof EnvelopePatch>;
export type Start = z.infer<typeof Start>;
export type Move = z.infer<typeof Move>;

/** The person an envelope or jar is for must live in the same household; null is the whole household. */
export async function forPerson(q: Queryable, householdId: number, userId: number | null) {
  if (userId === null) return;
  const [row] = await q.query('SELECT 1 FROM users WHERE id = $1 AND household_id = $2', [
    userId,
    householdId,
  ]);
  if (!row) throw new NotFoundException('Nie ma takiej osoby w domu.');
}

const SPENDING = `NOT t.transfer AND t.amount < 0 AND t.date BETWEEN $2::date AND $3::date`;

interface Row {
  id: number;
  name: string;
  group: (typeof GROUPS)[number];
  plan: number;
  planned: boolean;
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
    const rows = await this.db.query<Row>(
      `SELECT e.id, e.name, e.grp AS "group", coalesce(p.amount, 0) AS plan, p.amount IS NOT NULL AS planned,
              e.user_id AS "userId", u.name AS person,
              coalesce((SELECT json_agg(json_build_object('id', c.id, 'name', c.name) ORDER BY c.name)
                        FROM envelope_categories ec JOIN categories c ON c.id = ec.category_id
                        WHERE ec.envelope_id = e.id), '[]') AS categories
       FROM envelopes e LEFT JOIN envelope_plans p ON p.envelope_id = e.id AND p.month = $2::date
       LEFT JOIN users u ON u.id = e.user_id
       WHERE e.household_id = $1 AND ${seesPersonal('e.user_id', scope.member)} ORDER BY e.name, e.id`,
      [householdId, from],
    );
    const [spending, others, duplicates] = await Promise.all([
      this.spending(this.db, scope, from, to),
      householdOthers(this.db, scope.member),
      this.duplicates(scope, from, to),
    ]);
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
       WHERE e.household_id = $1 AND p.month = $2::date AND ${seesPersonal('e.user_id', scope.member)} LIMIT 1`,
      [householdId, `${addMonths(m, -1)}-01`],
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
    };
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
    const first = addMonths(m, -3);
    const last = addMonths(m, -1);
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
    return this.db.tx((q) => this.insert(q, who.householdId, e));
  }

  /** Accepts the proposal: one envelope per picked category. */
  @Writes()
  start(who: Member, s: Start) {
    return this.db.tx(async (q) => {
      for (const i of s.items) {
        await this.insert(q, who.householdId, {
          month: s.month,
          name: i.name,
          group: i.group,
          plan: i.plan,
          categoryIds: [i.categoryId],
          userId: null,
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
      if (p.categoryIds) await this.assign(q, who.householdId, id, p.categoryIds);
      if (p.plan !== undefined && p.month) await this.setPlan(q, id, p.month, p.plan);
    });
  }

  @Writes()
  async remove(who: Member, id: number): Promise<void> {
    const [row] = await this.db.query(
      'DELETE FROM envelopes WHERE id = $1 AND household_id = $2 RETURNING id',
      [id, who.householdId],
    );
    if (!row) throw new NotFoundException('Nie ma takiej koperty.');
  }

  /** "Dołóż z …": plan goes from one envelope to another, the month total stays the same. */
  @Writes()
  async move(who: Member, m: Move, dryRun = false) {
    const scope = await this.access.scope(who);
    return this.db.tx(async (q) => {
      const { from, to } = monthRange(m.month);
      const rows = await q.query<{ id: number; plan: number }>(
        `SELECT e.id, coalesce(p.amount, 0) AS plan FROM envelopes e
         LEFT JOIN envelope_plans p ON p.envelope_id = e.id AND p.month = $2::date
         WHERE e.household_id = $1 AND e.id = ANY($3::bigint[]) FOR UPDATE OF e`,
        [who.householdId, from, [m.from, m.to]],
      );
      const source = rows.find((r) => r.id === m.from);
      const target = rows.find((r) => r.id === m.to);
      if (!source || !target) throw new NotFoundException('Nie ma takiej koperty.');
      const spending = await this.spending(q, scope, from, to);
      const spent = (id: number) => spending.get(id)?.spent ?? 0;
      const r = movePlan(
        { ...source, spent: spent(source.id) },
        { ...target, spent: spent(target.id) },
        m.amount,
      );
      if ('error' in r) throw new BadRequestException(r.error);
      await this.setPlan(q, source.id, m.month, r.from);
      await this.setPlan(q, target.id, m.month, r.to);
      return r;
    }, dryRun);
  }

  /** The previous month's plan, envelope by envelope. */
  @Writes()
  async copy(who: Member, m: string) {
    const rows = await this.db.query(
      `INSERT INTO envelope_plans (envelope_id, month, amount)
       SELECT p.envelope_id, $2::date, p.amount FROM envelope_plans p JOIN envelopes e ON e.id = p.envelope_id
       WHERE e.household_id = $1 AND p.month = $3::date
       ON CONFLICT (envelope_id, month) DO UPDATE SET amount = excluded.amount RETURNING envelope_id`,
      [who.householdId, `${m}-01`, `${addMonths(m, -1)}-01`],
    );
    if (!rows.length) throw new BadRequestException('W poprzednim miesiącu nie ma planu do skopiowania.');
    return { copied: rows.length };
  }

  private async insert(q: Queryable, householdId: number, e: NewEnvelope) {
    await forPerson(q, householdId, e.userId);
    const [row] = await this.unique(() =>
      q.query<{ id: number }>(
        `INSERT INTO envelopes (household_id, name, grp, user_id) VALUES ($1, $2, $3, $4) RETURNING id`,
        [householdId, e.name, e.group, e.userId],
      ),
    );
    await this.assign(q, householdId, row.id, e.categoryIds);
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
  private async assign(q: Queryable, householdId: number, id: number, categoryIds: number[]) {
    const wanted = [...new Set(categoryIds)];
    const found = await q.query<{ id: number; name: string; envelopeId: number | null; envelope: string }>(
      `SELECT c.id, c.name, ec.envelope_id AS "envelopeId", e.name AS envelope FROM categories c
       LEFT JOIN envelope_categories ec ON ec.category_id = c.id LEFT JOIN envelopes e ON e.id = ec.envelope_id
       WHERE c.household_id = $1 AND c.id = ANY($2::bigint[])`,
      [householdId, wanted],
    );
    if (found.length !== wanted.length) throw new NotFoundException('Nie ma takiej kategorii.');
    const taken = found.find((c) => c.envelopeId !== null && c.envelopeId !== id);
    if (taken) {
      throw new BadRequestException(
        `Kategoria „${taken.name}” jest już w kopercie „${taken.envelope}”. Najpierw ją stamtąd usuń.`,
      );
    }
    await q.query('DELETE FROM envelope_categories WHERE envelope_id = $1', [id]);
    await q.query(
      `INSERT INTO envelope_categories (category_id, envelope_id) SELECT c, $2 FROM unnest($1::bigint[]) AS c`,
      [wanted, id],
    );
  }

  private setPlan(q: Queryable, id: number, m: string, amount: number) {
    return q.query(
      `INSERT INTO envelope_plans (envelope_id, month, amount) VALUES ($1, $2::date, $3)
       ON CONFLICT (envelope_id, month) DO UPDATE SET amount = excluded.amount`,
      [id, `${m}-01`, amount],
    );
  }

  private async own(q: Queryable, householdId: number, id: number) {
    const [row] = await q.query('SELECT 1 FROM envelopes WHERE id = $1 AND household_id = $2 FOR UPDATE', [
      id,
      householdId,
    ]);
    if (!row) throw new NotFoundException('Nie ma takiej koperty.');
  }

  private async unique<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if ((e as { constraint?: string }).constraint === 'envelopes_household_id_name_key')
        throw new BadRequestException('Koperta o tej nazwie już jest. Wybierz inną nazwę.');
      throw e;
    }
  }
}

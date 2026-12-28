import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Level, type Member, type Scope, Writes } from '../common/access.js';
import { today } from '../common/dates.js';
import { date } from '../common/zod.js';
import { Db } from '../db/db.service.js';
import { problem, says, tr } from '../i18n/texts.js';
import {
  type IndexQuarter,
  THING_KINDS,
  type ThingKind,
  type ThingTerms,
  type Worth,
  worthOn,
} from './engine.js';

const amount = z
  .number(says('common.giveAmount'))
  .min(0, says('things.valueNegative'))
  .max(1e9, says('common.amountTooLarge'));

export const ThingBody = z
  .object({
    kind: z.enum(THING_KINDS, says('things.pickKind')),
    name: z.string(says('things.giveName')).trim().min(1, says('things.giveName')).max(60),
    boughtOn: date,
    price: amount,
    /** A person of the household, or `shared` for the whole household. */
    owner: z.union([z.number().int().positive(), z.literal('shared')], says('things.pickOwner')),
    loanId: z
      .number()
      .int()
      .positive()
      .nullish()
      .transform((v) => v ?? null),
    soldOn: date.nullish().transform((v) => v ?? null),
    values: z
      .array(z.object({ date, value: amount }))
      .max(500)
      .default([]),
  })
  .superRefine((b, ctx) => {
    if (b.soldOn !== null && b.soldOn <= b.boughtOn)
      ctx.addIssue({ code: 'custom', path: ['soldOn'], message: tr('things.soldAfterPurchase') });
    if (b.values.some((v) => v.date < b.boughtOn || (b.soldOn !== null && v.date >= b.soldOn)))
      ctx.addIssue({ code: 'custom', path: ['values'], message: tr('things.valueWhileHeld') });
    if (new Set(b.values.map((v) => v.date)).size < b.values.length)
      ctx.addIssue({ code: 'custom', path: ['values'], message: tr('things.oneValueADay') });
  });
export type ThingBody = z.infer<typeof ThingBody>;

interface Row {
  id: number;
  kind: ThingKind;
  name: string;
  owner: number | null;
  ownerName: string | null;
  boughtOn: string;
  price: number;
  loanId: number | null;
  soldOn: string | null;
  values: { date: string; value: number }[];
}

/** A thing with everything needed to count what it is worth on any day. */
export interface Counted extends ThingTerms {
  id: number;
  loanId: number | null;
}

const ROW = `t.id, t.kind, t.name, t.user_id AS owner, u.name AS "ownerName", t.bought_on AS "boughtOn",
  t.price::float8 AS price, t.loan_id AS "loanId", t.sold_on AS "soldOn",
  coalesce((SELECT jsonb_agg(jsonb_build_object('date', v.date, 'value', v.value::float8) ORDER BY v.date)
            FROM thing_values v WHERE v.thing_id = t.id), '[]') AS values`;

/** Homes, cars and other things of value: what they are worth on a day, seen like accounts. */
@Injectable()
export class ThingsService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
  ) {}

  /** The index of prices of dwellings stored for the whole server, oldest first. */
  index(): Promise<IndexQuarter[]> {
    return this.db.query<IndexQuarter>('SELECT quarter, value FROM house_prices ORDER BY quarter');
  }

  /** Things of the given ids with their typed values, for counting. */
  async counted(ids: number[]): Promise<Counted[]> {
    if (!ids.length) return [];
    const rows = await this.rows(ids);
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      boughtOn: r.boughtOn,
      price: r.price,
      soldOn: r.soldOn,
      values: r.values,
      loanId: r.loanId,
    }));
  }

  /** Every thing the person sees, newest first; one seen only by its value shows no more than that. */
  async list(m: Member, day = today()) {
    const scope = await this.access.scope(m);
    const [rows, index] = await Promise.all([this.rows(scope.ids('thing', 'balance')), this.index()]);
    const loans = await this.loanNames(scope, rows);
    const things = rows
      .map((r) => this.view(scope, r, worthOn(r, index, day), loans))
      .toSorted((a, b) => Number(a.soldOn !== null) - Number(b.soldOn !== null) || b.id - a.id);
    return { things, index: index.at(-1)?.quarter ?? null };
  }

  /** One thing in full, with the values typed and what it is worth today. */
  async details(m: Member, id: number, day = today()) {
    const scope = await this.access.scope(m);
    scope.need('thing', id, 'full');
    const [[row], index] = await Promise.all([this.rows([id]), this.index()]);
    if (!row) throw new NotFoundException(problem('common.noThing'));
    return this.view(scope, row, worthOn(row, index, day), await this.loanNames(scope, [row]));
  }

  @Writes()
  async create(m: Member, b: ThingBody): Promise<{ id: number }> {
    const owner = await this.check(m, b);
    return this.db.tx(async (q) => {
      const [made] = await q.query<{ id: number }>(
        `INSERT INTO things (household_id, user_id, kind, name, bought_on, price, loan_id, sold_on)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [m.householdId, owner, b.kind, b.name, b.boughtOn, b.price, b.loanId, b.soldOn],
      );
      await this.saveValues(q, made!.id, b.values);
      return { id: made!.id };
    });
  }

  @Writes()
  async update(m: Member, id: number, b: ThingBody): Promise<void> {
    const scope = await this.access.scope({ ...m, whose: null });
    scope.need('thing', id, 'write');
    const saved = await this.db.one<{ loanId: number | null }>(
      'SELECT loan_id AS "loanId" FROM things WHERE id = $1',
      [id],
    );
    // The form never shows a loan the person does not see in full, so it cannot have taken it away.
    const kept = saved?.loanId ?? null;
    if (b.loanId === null && kept !== null && !scope.allows('loan', kept, 'full')) b = { ...b, loanId: kept };
    const owner = await this.check(m, { ...b, loanId: b.loanId === kept ? null : b.loanId });
    await this.db.tx(async (q) => {
      await q.query(
        `UPDATE things SET user_id = $2, kind = $3, name = $4, bought_on = $5, price = $6, loan_id = $7, sold_on = $8
         WHERE id = $1`,
        [id, owner, b.kind, b.name, b.boughtOn, b.price, b.loanId, b.soldOn],
      );
      await q.query('DELETE FROM thing_values WHERE thing_id = $1', [id]);
      await this.saveValues(q, id, b.values);
    });
  }

  @Writes()
  async remove(m: Member, id: number): Promise<void> {
    (await this.access.scope(m)).need('thing', id, 'write');
    await this.db.query('DELETE FROM things WHERE id = $1', [id]);
  }

  /** Today's value of the homes joined to each loan, only of homes seen in full: less would tell which loan a home is on. */
  async homesOf(scope: Scope, day = today()): Promise<Map<number, number>> {
    const ids = scope.ids('thing', 'full');
    const [things, index] = await Promise.all([this.counted(ids), this.index()]);
    const out = new Map<number, number>();
    for (const t of things) {
      const w = t.kind === 'home' && t.loanId !== null ? worthOn(t, index, day) : null;
      if (w) out.set(t.loanId!, Math.round(((out.get(t.loanId!) ?? 0) + w.value) * 100) / 100);
    }
    return out;
  }

  private rows(ids: number[]): Promise<Row[]> {
    return this.db.query<Row>(
      `SELECT ${ROW} FROM things t LEFT JOIN users u ON u.id = t.user_id WHERE t.id = ANY($1::bigint[]) ORDER BY t.id`,
      [ids],
    );
  }

  /** Names of the joined loans the person sees in full; a loan seen less stays unnamed. */
  private async loanNames(scope: Scope, rows: Row[]): Promise<Map<number, string>> {
    const ids = rows.flatMap((r) =>
      r.loanId !== null && scope.allows('loan', r.loanId, 'full') ? [r.loanId] : [],
    );
    if (!ids.length) return new Map();
    const loans = await this.db.query<{ id: number; name: string }>(
      'SELECT id, name FROM loans WHERE id = ANY($1::bigint[])',
      [ids],
    );
    return new Map(loans.map((l) => [l.id, l.name]));
  }

  /** The owner to save; a person must live in the household and a loan must be seen in full. */
  private async check(m: Member, b: ThingBody): Promise<number | null> {
    const scope = await this.access.scope({ ...m, whose: null });
    if (b.loanId !== null) scope.needRow('loan', b.loanId, 'full', 'common.noLoan');
    if (b.owner === 'shared') return null;
    const person = await this.db.one('SELECT 1 FROM users WHERE id = $1 AND household_id = $2', [
      b.owner,
      m.householdId,
    ]);
    if (!person) throw new BadRequestException(problem('things.pickOwner'));
    return b.owner;
  }

  private async saveValues(q: Pick<Db, 'query'>, id: number, values: ThingBody['values']) {
    if (!values.length) return;
    await q.query(
      `INSERT INTO thing_values (thing_id, date, value) SELECT $1, * FROM unnest($2::date[], $3::numeric[])`,
      [id, values.map((v) => v.date), values.map((v) => v.value)],
    );
  }

  private view(scope: Scope, r: Row, worth: Worth | null, loans: Map<number, string>) {
    const level = scope.level('thing', r.id) as Exclude<Level, 'hidden'>;
    const base = {
      id: r.id,
      kind: r.kind,
      name: r.name,
      level,
      /** Today's value; null before the purchase and after the sale. */
      value: worth?.value ?? null,
      /** The quarter of the index today's value of a home was carried with. */
      estimate: worth?.estimate ?? null,
      soldOn: r.soldOn,
      canChange: scope.allows('thing', r.id, 'write'),
    };
    if (level !== 'full') return { ...base, full: null };
    return {
      ...base,
      full: {
        owner: r.owner,
        ownerName: r.ownerName,
        boughtOn: r.boughtOn,
        price: r.price,
        loanId: r.loanId !== null && loans.has(r.loanId) ? r.loanId : null,
        loanName: r.loanId === null ? null : (loans.get(r.loanId) ?? null),
        values: r.values,
      },
    };
  }
}

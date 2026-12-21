import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { type Member, mayWrite, seesPersonal, Writes } from '../common/access.js';
import { shiftMonth, today } from '../common/dates.js';
import { fromGrosze, grosze, sumMoney } from '../common/money.js';
import { day, month } from '../common/zod.js';
import { Db, type Queryable } from '../db/db.service.js';
import { amountAt } from '../envelopes/engine.js';
import { forPerson, planFrom, setAmount } from '../envelopes/plans.js';
import { problem, tr } from '../i18n/texts.js';
import { goalWay, jarStatus } from './engine.js';

const money = (what: string) =>
  z
    .number({ error: tr('savings.give', { what }) })
    .positive(tr('savings.giveAboveZero', { what }))
    .max(1e9, tr('common.amountTooLarge'));
const jarFields = {
  name: z
    .string({ error: tr('common.giveName') })
    .trim()
    .min(1, tr('common.giveName'))
    .max(40, tr('savings.max40')),
  /** Null: money that just gathers, for no named goal. */
  target: money('cel').nullable(),
  /** What goes into it every month from the given one on. */
  monthly: z
    .number({ error: tr('common.giveAmount') })
    .min(0, tr('common.amountNegative'))
    .max(1e9, tr('common.amountTooLarge')),
  due: month.nullable(),
  userId: z
    .number({ error: tr('savings.pickPerson') })
    .int()
    .positive()
    .nullable(),
};
export const NewJar = z.object({
  ...jarFields,
  target: jarFields.target.default(null),
  due: jarFields.due.default(null),
  monthly: jarFields.monthly.default(0),
  userId: jarFields.userId.default(null),
  initial: z
    .number({ error: tr('common.giveAmount') })
    .min(0, tr('common.amountNegative'))
    .max(1e9)
    .default(0),
  day: day.optional(),
});
export const JarPatch = z.object({ ...jarFields, month }).partial();
export const Deposit = z.object({
  amount: z
    .number({ error: tr('common.giveAmount') })
    .min(-1e9)
    .max(1e9, tr('common.amountTooLarge'))
    .refine((a) => a !== 0, tr('savings.amountNotZero')),
  date: day,
});
export const JarCard = z.object({ day: day.optional(), amounts: z.enum(['0', '1']).optional() });
export type NewJar = z.infer<typeof NewJar>;
export type JarPatch = z.infer<typeof JarPatch>;
export type Deposit = z.infer<typeof Deposit>;

interface JarRow {
  id: number;
  name: string;
  target: number | null;
  start: string;
  due: string | null;
  initial: number;
  userId: number | null;
  person: string | null;
  createdAt: string;
}
interface MonthAmount {
  jarId: number;
  month: string;
  amount: number;
}

/** A jar with everything that went in and out, in grosze. */
export class JarMoney {
  constructor(
    readonly jar: JarRow,
    private readonly from: string,
    private readonly plans: { month: string; amount: number }[],
    /** Deposits and withdrawals by hand, and money moved from or to envelopes, by month. */
    private readonly moves: { month: string; amount: number }[],
  ) {}

  /** The monthly amount set for a month. */
  amount(month: string): number {
    return month < this.from || month < this.jar.start ? 0 : amountAt(this.plans, month);
  }

  /** What went in in a month, less what was taken out. */
  given(month: string): number {
    return this.amount(month) + this.moved(month, month);
  }

  /** What it has at the end of a month. */
  saved(month: string): number {
    let sum = grosze(this.jar.initial) + this.moved('', month);
    for (let m = this.jar.start > this.from ? this.jar.start : this.from; m <= month; m = shiftMonth(m, 1))
      sum += this.amount(m);
    return sum;
  }

  private moved(from: string, to: string) {
    return this.moves.filter((x) => x.month >= from && x.month <= to).reduce((s, x) => s + x.amount, 0);
  }
}

@Injectable()
export class JarsService {
  constructor(private readonly db: Db) {}

  /** The jars a person sees with their money. `until`: deposits after this day are left out. */
  async money(q: Queryable, who: Member, until?: string): Promise<JarMoney[]> {
    const jars = await q.query<JarRow>(
      `SELECT j.id, j.name, j.target, to_char(j.start, 'YYYY-MM') AS start, to_char(j.due, 'YYYY-MM') AS due,
              j.initial, j.user_id AS "userId", u.name AS person, j.created_at AS "createdAt"
       FROM jars j LEFT JOIN users u ON u.id = j.user_id
       WHERE j.household_id = $1 AND ${seesPersonal('j.user_id', who)} ORDER BY j.due NULLS LAST, j.name`,
      [who.householdId],
    );
    if (!jars.length) return [];
    const ids = jars.map((j) => j.id);
    const [from, plans, moves] = await Promise.all([
      planFrom(q, who.householdId),
      q.query<MonthAmount>(
        `SELECT jar_id AS "jarId", to_char(month, 'YYYY-MM') AS month, amount FROM jar_plans
         WHERE jar_id = ANY($1::bigint[])`,
        [ids],
      ),
      q.query<MonthAmount>(
        `SELECT jar_id AS "jarId", to_char(date, 'YYYY-MM') AS month, sum(amount) AS amount FROM jar_deposits
           WHERE jar_id = ANY($1::bigint[]) AND ($2::date IS NULL OR date <= $2) GROUP BY 1, 2
         UNION ALL
         SELECT to_jar, to_char(month, 'YYYY-MM'), sum(amount) FROM envelope_moves
           WHERE to_jar = ANY($1::bigint[]) GROUP BY 1, 2
         UNION ALL
         SELECT from_jar, to_char(month, 'YYYY-MM'), -sum(amount) FROM envelope_moves
           WHERE from_jar = ANY($1::bigint[]) GROUP BY 1, 2`,
        [ids, until ?? null],
      ),
    ]);
    const of = (rows: MonthAmount[], id: number) =>
      rows.filter((r) => r.jarId === id).map((r) => ({ month: r.month, amount: grosze(r.amount) }));
    return jars.map((j) => new JarMoney(j, from ?? j.start, of(plans, j.id), of(moves, j.id)));
  }

  /** One jar as the screens show it in a month. */
  view(who: Member, j: JarMoney, month: string) {
    const [saved, monthly] = [fromGrosze(j.saved(month)), fromGrosze(j.amount(month))];
    const { id, name, target, start, due, initial, userId, person } = j.jar;
    return {
      ...jarStatus({ target, monthly, start, due, initial, saved }, month),
      id,
      name,
      target,
      start,
      due,
      initial,
      userId,
      person,
      monthly,
      saved,
      savedThisMonth: fromGrosze(j.given(month)),
      canChange: mayWrite(who),
    };
  }

  /** Jars with their status on a day, the soonest due first. Their money is on the accounts. */
  async list(who: Member, d = today()) {
    const items = (await this.money(this.db, who, d)).map((j) => this.view(who, j, d.slice(0, 7)));
    return {
      day: d,
      items,
      totals: {
        count: items.length,
        saved: sumMoney(items.map((j) => j.saved)),
        target: sumMoney(items.map((j) => j.target ?? 0)),
        monthly: sumMoney(items.map((j) => j.monthly)),
        late: items.filter((j) => j.late > 0 || j.overdue).length,
      },
    };
  }

  /**
   * A jar with a goal, for a picture: its share of the goal at the start and at the end of every month up to
   * `day`, the month at this pace and the month it was reached. Amounts come only with `amounts`.
   */
  async card(
    who: Member,
    id: number,
    { day: d = today(), amounts = false }: { day?: string; amounts?: boolean },
  ) {
    const j = (await this.money(this.db, who, d)).find((x) => x.jar.id === id);
    if (!j || j.jar.target === null) throw new NotFoundException(problem('savings.noJar'));
    const month = d.slice(0, 7);
    const v = this.view(who, j, month);
    const path = [j.saved(shiftMonth(j.jar.start, -1))];
    for (let m = j.jar.start; m <= month; m = shiftMonth(m, 1)) path.push(j.saved(m));
    const way = goalWay(path, j.jar.target, j.jar.start);
    return {
      name: j.jar.name,
      start: j.jar.start,
      month,
      due: j.jar.due,
      share: way.shares.at(-1)!,
      shares: way.shares,
      done: v.done,
      finish: v.finish,
      reached: v.done ? way.reached : null,
      amounts: amounts
        ? { target: j.jar.target, saved: v.saved, path: path.map(fromGrosze), left: v.left }
        : null,
    };
  }

  @Writes()
  async create(who: Member, j: NewJar) {
    const start = (j.day ?? today()).slice(0, 7);
    if (j.due && j.due < start)
      throw new BadRequestException({
        message: tr('savings.dueInPastDot'),
        fields: { due: tr('savings.pickLaterMonth') },
      });
    return this.db.tx(async (q) => {
      await forPerson(q, who.householdId, j.userId);
      const [row] = await this.unique(() =>
        q.query<{ id: number }>(
          `INSERT INTO jars (household_id, name, target, start, due, initial, user_id, created_by)
           VALUES ($1, $2, $3, $4::date, $5::date, $6, $7, $8) RETURNING id`,
          [
            who.householdId,
            j.name,
            j.target,
            `${start}-01`,
            j.due && `${j.due}-01`,
            j.initial,
            j.userId,
            who.id,
          ],
        ),
      );
      await planFrom(q, who.householdId, start);
      await setAmount(q, 'jar', row!.id, start, j.monthly, true);
      return { id: row!.id };
    });
  }

  @Writes()
  async update(who: Member, id: number, p: JarPatch): Promise<void> {
    await this.db.tx(async (q) => {
      const jar = await this.own(q, who, id);
      if (p.due && p.due < jar.start)
        throw new BadRequestException({
          message: tr('savings.dueBeforeStart'),
          fields: { due: tr('savings.pickLaterMonth') },
        });
      await this.unique(() =>
        q.query(
          `UPDATE jars SET name = coalesce($2, name), target = CASE WHEN $3 THEN $4::numeric ELSE target END,
                  due = CASE WHEN $5 THEN $6::date ELSE due END WHERE id = $1`,
          [
            id,
            p.name ?? null,
            p.target !== undefined,
            p.target ?? null,
            p.due !== undefined,
            p.due ? `${p.due}-01` : null,
          ],
        ),
      );
      if (p.monthly !== undefined)
        await setAmount(q, 'jar', id, p.month ?? today().slice(0, 7), p.monthly, true);
      if (p.userId !== undefined) {
        await forPerson(q, who.householdId, p.userId);
        await q.query('UPDATE jars SET user_id = $2 WHERE id = $1', [id, p.userId]);
      }
    });
  }

  @Writes()
  async remove(who: Member, id: number): Promise<void> {
    const [row] = await this.db.query('DELETE FROM jars WHERE id = $1 AND household_id = $2 RETURNING id', [
      id,
      who.householdId,
    ]);
    if (!row) throw new NotFoundException(problem('savings.noJar'));
  }

  /** A deposit (positive) or a withdrawal (negative) apart from the monthly amount; a jar never goes below zero. */
  @Writes()
  async deposit(who: Member, id: number, d: Deposit): Promise<void> {
    await this.db.tx(async (q) => {
      await this.own(q, who, id);
      const jar = (await this.money(q, who)).find((j) => j.jar.id === id)!;
      if (jar.saved(d.date.slice(0, 7)) + grosze(d.amount) < 0)
        throw new BadRequestException({
          message: tr('savings.notEnoughDot'),
          fields: { amount: tr('savings.notEnough') },
        });
      await q.query(
        'INSERT INTO jar_deposits (jar_id, date, amount, user_id) VALUES ($1, $2::date, $3, $4)',
        [id, d.date, d.amount, who.id],
      );
    });
  }

  private async own(q: Queryable, who: Member, id: number) {
    const [row] = await q.query<{ start: string }>(
      `SELECT to_char(start, 'YYYY-MM') AS start FROM jars WHERE id = $1 AND household_id = $2 FOR UPDATE`,
      [id, who.householdId],
    );
    if (!row) throw new NotFoundException(problem('savings.noJar'));
    return row;
  }

  private async unique<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if ((e as { constraint?: string }).constraint === 'jars_household_id_name_key')
        throw new BadRequestException({
          message: tr('savings.nameTakenDot'),
          fields: { name: tr('savings.nameTaken') },
        });
      throw e;
    }
  }
}

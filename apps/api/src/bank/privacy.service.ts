import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  Access,
  hiddenFrom,
  Imports,
  type Member,
  personalRow,
  type Role,
  type Scope,
  seenTx,
  seesCategory,
  withoutNumbers,
} from '../common/access.js';
import { today } from '../common/dates.js';
import { Db, type Queryable } from '../db/db.service.js';
import { personalLines, revealDay } from './engine.js';
import { problem, tr, says } from '../i18n/texts.js';

const day = z.iso.date(says('common.dateFormat'));
const people = z.array(z.number().int().positive()).max(50);

export const Privacy = z.object({ hiddenFrom: people, until: day.nullable().default(null) });
export type Privacy = z.infer<typeof Privacy>;
export const HideRule = z.object({
  on: z.boolean(),
  categoryId: z.number(says('bank.pickCategory')).int().positive().nullable().default(null),
  hiddenFrom: people.default([]),
  days: z
    .number()
    .int()
    .min(1, says('bank.atLeastOneDay'))
    .max(366, says('bank.atMostYear'))
    .nullable()
    .default(null),
});
export type HideRule = z.infer<typeof HideRule>;
export const PersonalQuery = z.object({
  month: z.string().regex(/^(19|20|21)\d\d-(0[1-9]|1[0-2])$/, says('common.monthFormat')),
});

/** Purchases hidden from chosen people of the household, and the rule that hides new ones by category. */
@Injectable()
export class PrivacyService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
  ) {}

  /** Who does not see a purchase and until when; an empty list shows it to everyone again. */
  @Imports()
  async set(m: Member, txId: number, p: Privacy): Promise<void> {
    const scope = await this.access.scope(m);
    const day = today();
    if (p.hiddenFrom.length && p.until !== null && p.until <= day)
      throw new BadRequestException(problem('bank.revealLater'));
    await this.db.tx(async (q) => {
      const [tx] = await q.query<{ accountId: number; amount: number; by: number | null }>(
        `SELECT t.account_id AS "accountId", t.amount,
                (SELECT min(h.hidden_by) FROM tx_hidden h
                 WHERE h.tx_id = t.id AND (h.until IS NULL OR h.until > current_date)) AS by
         FROM bank_tx t WHERE t.id = $1 AND NOT ${hiddenFrom('t.id', '$2')} FOR UPDATE OF t`,
        [txId, m.id],
      );
      scope.needRow('bank', tx?.accountId, 'upload', 'bank.noTransaction');
      if (tx!.by !== null && Number(tx!.by) !== m.id)
        throw new ForbiddenException(tr('bank.onlyHiderChanges'));
      if (p.hiddenFrom.length && Number(tx!.amount) >= 0)
        throw new BadRequestException(problem('bank.onlyExpenseHidden'));
      const others = await this.others(q, m);
      const unknown = p.hiddenFrom.find((id) => !others.some((o) => o.id === id));
      if (unknown !== undefined) throw new NotFoundException(problem('common.noPerson'));
      await q.query('DELETE FROM tx_hidden WHERE tx_id = $1', [txId]);
      await q.query(
        `INSERT INTO tx_hidden (tx_id, user_id, hidden_by, until)
         SELECT $1, u, $2, $3::date FROM unnest($4::bigint[]) AS u ON CONFLICT DO NOTHING`,
        [txId, m.id, p.until, [...new Set(p.hiddenFrom)]],
      );
    });
  }

  /** Purchases the member hid that are still hidden, newest first. */
  mine(m: Member) {
    return this.db.query<{
      id: number;
      date: string;
      amount: number;
      description: string;
      account: string;
      currency: string;
      until: string | null;
      from: { id: number; name: string }[];
    }>(
      `SELECT t.id, t.date, t.amount, ${withoutNumbers('t.description', '$1')} AS description, a.name AS account,
              a.currency, min(h.until) AS until,
              json_agg(json_build_object('id', u.id, 'name', u.name) ORDER BY u.name) AS "from"
       FROM tx_hidden h JOIN bank_tx t ON t.id = h.tx_id JOIN bank_accounts a ON a.id = t.account_id
       JOIN users u ON u.id = h.user_id
       WHERE h.hidden_by = $1 AND (h.until IS NULL OR h.until > current_date) AND a.household_id = $2
       GROUP BY t.id, a.name, a.currency ORDER BY t.date DESC, t.id DESC LIMIT 200`,
      [m.id, m.householdId],
    );
  }

  /**
   * "Wydatki osobiste" of a month: for every other person, what they hid from the member on accounts
   * the member sees in full, in PLN. Every person has a line, also at zero.
   */
  async personal(who: Member | Scope, month: string) {
    const scope = 'member' in who ? who : await this.access.scope(who);
    const m = scope.member;
    const [others, sums] = await Promise.all([
      this.others(this.db, m),
      this.db.query<{ userId: number; amount: number }>(
        `SELECT u.id AS "userId", coalesce(sum(-pln(t)), 0) AS amount
         FROM ${seenTx('$1')} t JOIN users u ON t.fingerprint = 'personal:' || u.id
           AND u.household_id = $4
         WHERE ${personalRow('t')} AND NOT t.transfer AND t.account_id = ANY($2::bigint[]) AND t.date = $3::date
         GROUP BY u.id`,
        [m.id, scope.ids('bank'), `${month}-01`, m.householdId],
      ),
    ]);
    return { month, people: personalLines(others, sums) };
  }

  /** The member's rule for new purchases, with the category "Prezenty" offered when there is none yet. */
  async rule(m: Member) {
    const [rule] = await this.db.query<HideRule>(
      `SELECT true AS on, category_id AS "categoryId", hidden_from::int[] AS "hiddenFrom", days
       FROM hide_rules WHERE user_id = $1`,
      [m.id],
    );
    if (rule) return rule;
    const [gifts] = await this.db.query<{ id: number }>(
      `SELECT id FROM categories WHERE household_id = $1 AND name = 'Prezenty' AND ${seesCategory('id', '$2')}`,
      [m.householdId, m.id],
    );
    return { on: false, categoryId: gifts?.id ?? null, hiddenFrom: [], days: null };
  }

  @Imports()
  async setRule(m: Member, r: HideRule): Promise<void> {
    if (!r.on) {
      await this.db.query('DELETE FROM hide_rules WHERE user_id = $1', [m.id]);
      return;
    }
    if (r.categoryId === null) throw new BadRequestException(problem('bank.pickCategoryDot'));
    if (!r.hiddenFrom.length) throw new BadRequestException(problem('bank.pickFromWhom'));
    await this.db.tx(async (q) => {
      const [c] = await q.query(
        `SELECT 1 FROM categories WHERE id = $1 AND household_id = $2 AND ${seesCategory('id', '$3')}`,
        [r.categoryId, m.householdId, m.id],
      );
      if (!c) throw new NotFoundException(problem('common.noCategory'));
      const others = await this.others(q, m);
      if (r.hiddenFrom.some((id) => !others.some((o) => o.id === id)))
        throw new NotFoundException(problem('common.noPerson'));
      await q.query(
        `INSERT INTO hide_rules (user_id, category_id, hidden_from, days) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id) DO UPDATE SET category_id = excluded.category_id,
           hidden_from = excluded.hidden_from, days = excluded.days`,
        [m.id, r.categoryId, [...new Set(r.hiddenFrom)], r.days],
      );
    });
  }

  /**
   * Hides new transactions `ids` by the rules of the household's people (only the `actor`'s when `onlyActor`):
   * an expense of the rule's category, on an account its person may change, that nobody has hidden yet.
   * Never from the `actor`, who added, imported or categorised them and so already knows them.
   */
  async hideByRule(
    q: Queryable,
    householdId: number,
    ids: number[],
    actor: number,
    onlyActor = false,
  ): Promise<void> {
    if (!ids.length) return;
    const rules = await q.query<{
      userId: number;
      role: Role;
      categoryId: number;
      hiddenFrom: number[];
      days: number | null;
    }>(
      `SELECT r.user_id AS "userId", u.role, r.category_id AS "categoryId", r.hidden_from::int[] AS "hiddenFrom", r.days
       FROM hide_rules r JOIN users u ON u.id = r.user_id
       WHERE u.household_id = $1 AND u.disabled_at IS NULL AND ($2::bigint IS NULL OR r.user_id = $2)`,
      [householdId, onlyActor ? actor : null],
    );
    for (const r of rules) {
      const scope = await this.access.scope({ id: r.userId, householdId, role: r.role });
      const txs = await q.query<{ id: number; date: string }>(
        `SELECT t.id, to_char(t.date, 'YYYY-MM-DD') AS date FROM bank_tx t
         WHERE t.id = ANY($1::bigint[]) AND $2 IN (SELECT p.category_id FROM bank_tx_parts p WHERE p.tx_id = t.id) AND t.amount < 0 AND NOT t.transfer
           AND t.account_id = ANY($3::bigint[]) AND NOT EXISTS (SELECT 1 FROM tx_hidden h WHERE h.tx_id = t.id)`,
        [ids, r.categoryId, scope.whole.ids('bank', 'upload')],
      );
      for (const t of txs) {
        await q.query(
          `INSERT INTO tx_hidden (tx_id, user_id, hidden_by, until)
           SELECT $1, u.id, $2, $3::date FROM users u
           WHERE u.id = ANY($4::bigint[]) AND u.household_id = $5 AND u.id <> $2 AND u.id <> $6 ON CONFLICT DO NOTHING`,
          [t.id, r.userId, revealDay(t.date, r.days), r.hiddenFrom, householdId, actor],
        );
      }
    }
  }

  private others(q: Queryable, m: Member) {
    return householdOthers(q, m);
  }
}

/** The other people of the member's household, who may hide purchases from them and from whom they may hide. */
export function householdOthers(q: Queryable, m: Member) {
  return q.query<{ id: number; name: string }>(
    'SELECT id, name FROM users WHERE household_id = $1 AND id <> $2 ORDER BY id',
    [m.householdId, m.id],
  );
}

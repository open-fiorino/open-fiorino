import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { hiddenFrom } from '../common/access.js';
import { logLine } from '../common/log.js';
import { Db, type Queryable } from '../db/db.service.js';
import {
  afterRules,
  afterUpdate,
  categorizer,
  type Chosen,
  LIST_VERSION,
  type Present,
  type Tx,
} from './categorizer.js';
import type { KindChoices } from './companies.js';
import { habits, type Paid, shopKey } from './habits.js';
import { type Rule, STARTING_CATEGORIES } from './engine.js';

/** New transactions on their way in; `accountId` is null while their account does not exist yet. */
export interface Fresh {
  accountId: number | null;
  memberId: number;
  rows: Paid[];
}
type Row = Tx & Present & { id: number; accountId: number; hidden: boolean };

/** Older transactions compared with a new list of companies at a time. */
const BATCH = 2000;

/** Gives transactions their categories: at the import, after a change of rules and after an update of the app. */
@Injectable()
export class CategoriesService implements OnApplicationBootstrap {
  private readonly log = new Logger('Categories');

  constructor(private readonly db: Db) {}

  onApplicationBootstrap() {
    void this.refresh().catch((e) => this.log.error(logLine`refresh: ${e}`));
  }

  /** Once per household, the first time it works with bank data: its starting categories. */
  async setup(q: Queryable, householdId: number) {
    const [first] = await q.query(
      `UPDATE households SET bank_ready = true, companies_seen = $2 WHERE id = $1 AND NOT bank_ready RETURNING id`,
      [householdId, LIST_VERSION],
    );
    if (!first) return;
    await q.query(
      `INSERT INTO categories (household_id, key, name) SELECT $1, k, n FROM unnest($2::text[], $3::text[]) AS x(k, n)
       ON CONFLICT (household_id, name) DO UPDATE SET key = excluded.key`,
      [householdId, Object.keys(STARTING_CATEGORIES), Object.values(STARTING_CATEGORIES)],
    );
  }

  /** How this home sorts its transactions; the preview of a file and its import ask the same one. */
  async chooser(q: Queryable, householdId: number, fresh?: Fresh): Promise<(tx: Tx) => Chosen | null> {
    const rules = await q.query<Rule>(
      'SELECT id, pattern, category_id AS "categoryId" FROM category_rules WHERE household_id = $1',
      [householdId],
    );
    const { starting, choices } = await this.kinds(q, householdId);
    const learned = fresh && (await this.learned(q, householdId, fresh));
    return categorizer(rules, starting, learned, choices);
  }

  /** Where kinds of companies go: the starting categories by their key, and what the home chose instead. */
  async kinds(
    q: Queryable,
    householdId: number,
  ): Promise<{ starting: Map<string, number>; choices: KindChoices }> {
    const starting = await q.query<{ id: number; key: string }>(
      'SELECT id, key FROM categories WHERE household_id = $1 AND key IS NOT NULL',
      [householdId],
    );
    const choices = await q.query<{ kind: string; categoryId: number | null }>(
      'SELECT kind, category_id AS "categoryId" FROM company_kinds WHERE household_id = $1',
      [householdId],
    );
    return {
      starting: new Map(starting.map((c) => [c.key, c.id])),
      choices: new Map(choices.map((c) => [c.kind, c.categoryId])),
    };
  }

  /**
   * Categories chosen by hand for the shops of new transactions. Only purchases known to everybody who sees the account
   * the new ones go to may teach, or a category would betray a hidden one.
   */
  private async learned(q: Queryable, householdId: number, { accountId, memberId, rows }: Fresh) {
    const wanted = new Set(rows.map(shopKey));
    wanted.delete(null);
    if (!wanted.size) return undefined;
    const choices = (
      await q.query<Paid & { id: number; categoryId: number }>(
        `SELECT t.id, t.description, t.counterparty, t.counter_account AS "counterAccount", t.category_id AS "categoryId"
         FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id
         WHERE a.household_id = $1 AND t.chosen_at IS NOT NULL AND t.category_id IS NOT NULL AND NOT t.transfer
           AND NOT EXISTS (SELECT 1 FROM bank_tx_splits s WHERE s.tx_id = t.id)
         ORDER BY t.chosen_at DESC, t.id DESC`,
        [householdId],
      )
    ).flatMap((c) => {
      const key = shopKey(c);
      return key && wanted.has(key) ? [{ ...c, key }] : [];
    });
    if (!choices.length) return undefined;
    const known = await q.query<{ id: number }>(
      `SELECT x.id FROM unnest($1::bigint[]) AS x(id) WHERE NOT EXISTS (
         SELECT 1 FROM users u WHERE u.household_id = $2 AND NOT tx_open(x.id, u.id)
           AND CASE WHEN $3::bigint IS NULL THEN u.id = $4 OR u.role <> 'child' ELSE bank_account_open($3, u.id) END)`,
      [choices.map((c) => c.id), householdId, accountId, memberId],
    );
    const ids = new Set(known.map((k) => k.id));
    return habits(choices.filter((c) => ids.has(c.id)));
  }

  /** Categories of transactions that have just come in. */
  async applyNew(q: Queryable, householdId: number, ids: number[], fresh: Fresh): Promise<void> {
    await this.apply(q, householdId, ids, undefined, fresh);
  }

  /**
   * Applies the household's rules to every transaction not categorized by hand (or only to `ids`).
   * Returns how many changed, counting only what `seen.viewer` sees on accounts `seen.accounts` when given.
   */
  async apply(
    q: Queryable,
    householdId: number,
    ids?: number[],
    seen?: { accounts: number[]; viewer: number },
    fresh?: Fresh,
  ): Promise<number> {
    if (ids && !ids.length) return 0;
    const choose = await this.chooser(q, householdId, fresh);
    const rows = await q.query<Row>(
      `SELECT t.id, t.account_id AS "accountId", t.description, t.counterparty, t.amount,
              t.counter_account AS "counterAccount", t.bank_category AS "bankCategory", a.bank, t.category_id AS "categoryId", t.category_by AS "categoryBy", ${hiddenFrom('t.id', '$3')} AS hidden
       FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id
       WHERE a.household_id = $1 AND t.category_by IS DISTINCT FROM 'user' AND ($2::bigint[] IS NULL OR t.id = ANY($2))`,
      [householdId, ids ?? null, seen?.viewer ?? null],
    );
    const changed = await this.save(q, rows, (r) => afterRules(r, choose(r)));
    return seen
      ? changed.filter((r) => !r.hidden && seen.accounts.includes(r.accountId)).length
      : changed.length;
  }

  /** Transactions from before an update of the list get what the new one knows; homes one after another. */
  async refresh(): Promise<void> {
    for (;;) {
      const [home] = await this.db.query<{ id: number }>(
        'SELECT id FROM households WHERE bank_ready AND companies_seen IS DISTINCT FROM $1 ORDER BY id LIMIT 1',
        [LIST_VERSION],
      );
      if (!home) return;
      await this.refreshHome(home.id);
    }
  }

  private async refreshHome(id: number) {
    const choose = await this.chooser(this.db, id);
    for (let last = 0; ;) {
      const rows = await this.db.query<Row>(
        `SELECT t.id, t.description, t.counterparty, t.amount, t.counter_account AS "counterAccount",
                t.bank_category AS "bankCategory", a.bank, t.category_id AS "categoryId",
                t.category_by AS "categoryBy"
         FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id
         WHERE a.household_id = $1 AND t.id > $2 AND (t.category_by IS NULL OR t.category_by = 'rule')
         ORDER BY t.id LIMIT ${BATCH}`,
        [id, last],
      );
      if (!rows.length) break;
      await this.save(this.db, rows, (r) => afterUpdate(r, choose(r)));
      last = rows.at(-1)!.id;
    }
    await this.db.query('UPDATE households SET companies_seen = $2 WHERE id = $1', [id, LIST_VERSION]);
  }

  /** Writes what changed, except where a person was faster. */
  private async save(q: Queryable, rows: Row[], next: (r: Row) => Present): Promise<Row[]> {
    const changes = rows
      .map((row) => ({ row, to: next(row) }))
      .filter(({ row, to }) => row.categoryId !== to.categoryId || row.categoryBy !== to.categoryBy);
    if (changes.length)
      await q.query(
        `UPDATE bank_tx t SET category_id = x.c, category_by = x.by
         FROM unnest($1::bigint[], $2::bigint[], $3::text[]) AS x(id, c, by)
         WHERE t.id = x.id AND t.category_by IS DISTINCT FROM 'user'`,
        [
          changes.map((c) => c.row.id),
          changes.map((c) => c.to.categoryId),
          changes.map((c) => c.to.categoryBy),
        ],
      );
    return changes.filter(({ row, to }) => row.categoryId !== to.categoryId).map((c) => c.row);
  }
}

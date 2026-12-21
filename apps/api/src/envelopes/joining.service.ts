import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { type CategoryKey, EARLIER_CATEGORIES, normalizeText, STARTING_CATEGORIES } from '../bank/engine.js';
import { type Member, seesCategory, Writes } from '../common/access.js';
import { Db, type Queryable } from '../db/db.service.js';
import { problem, tr } from '../i18n/texts.js';
import { guessKind } from '../savings/engine.js';
import { amountAt } from './engine.js';
import { STARTING_ENVELOPES } from './starting.js';

export const Join = z.object({
  items: z.array(z.string().max(40)).min(1, tr('envelopes.pickSomeEnvelope')).max(100),
});
export type Join = z.infer<typeof Join>;

/** The starting envelope each earlier category goes to. */
const EARLIER: Record<keyof typeof EARLIER_CATEGORIES, CategoryKey> = {
  home: 'fixed',
  subscriptions: 'fixed',
  clothes: 'shopping',
  gifts: 'shopping',
  other: 'shopping',
};
/** Names people often gave to categories of their own. */
const BY_NAME: Record<string, CategoryKey> = {
  zwierzeta: 'children',
  podroze: 'fun',
  wakacje: 'fun',
  hobby: 'fun',
  sport: 'fun',
  paliwo: 'transport',
  samochod: 'transport',
  auto: 'transport',
  rachunki: 'fixed',
  abonamenty: 'fixed',
  uroda: 'health',
  kosmetyki: 'health',
};

interface Category {
  id: number;
  name: string;
  key: string | null;
  userId: number | null;
  kind: 'need' | 'want' | null;
  envelopeId: number | null;
  /** How many categories that envelope has. */
  together: number | null;
  spent: number;
}
interface Item {
  id: string;
  /** What the category that stays is called and which starting one it is. */
  name: string;
  key: CategoryKey | null;
  categories: Category[];
}

interface EnvelopeRow {
  id: number;
  [column: string]: unknown;
}
/** Everything one joining changed, as it was. */
interface Undo {
  keep: { id: number; name: string; key: string | null; kind: string | null };
  gone: {
    id: number;
    name: string;
    key: string | null;
    userId: number | null;
    kind: string | null;
    tx: number[];
    splits: number[];
    rules: number[];
    bills: number[];
    hide: number[];
    /** Kinds of companies; a joining from before they could be chosen has none. */
    companies?: string[];
  }[];
  envelopes: EnvelopeRow[];
  links: { category_id: number; envelope_id: number }[];
  plans: Record<string, unknown>[];
  moves: Record<string, unknown>[];
}

/**
 * Joins categories, so that an envelope is one category. It changes past months, so nothing is joined before the home
 * agrees, and the last joining can be undone.
 */
@Injectable()
export class JoiningService {
  constructor(private readonly db: Db) {}

  /** The starting category this one belongs to; null for one of the home's own. */
  target(c: { key: string | null; name: string }): CategoryKey | null {
    if (c.key && c.key in EARLIER) return EARLIER[c.key as keyof typeof EARLIER];
    return (c.key as CategoryKey | null) ?? BY_NAME[normalizeText(c.name)] ?? null;
  }

  /** What to join: several categories of one envelope, and earlier categories that are one starting envelope now. */
  async proposal(who: Member) {
    const [[home], items, last] = await Promise.all([
      this.db.query<{ declined: boolean }>('SELECT join_declined AS declined FROM households WHERE id = $1', [
        who.householdId,
      ]),
      this.items(this.db, who),
      this.db.one('SELECT 1 FROM category_joins WHERE household_id = $1', [who.householdId]),
    ]);
    return {
      declined: home!.declined,
      undo: !!last,
      items: items.map((i) => {
        const start = STARTING_ENVELOPES.find((e) => e.key === i.key);
        return {
          id: i.id,
          name: i.name,
          color: start?.color ?? null,
          icon: start?.icon ?? (i.key === 'fixed' ? 'payments' : 'envelope'),
          fixed: i.key === 'fixed',
          categories: i.categories.map((c) => ({ id: c.id, name: c.name })),
        };
      }),
    };
  }

  private async items(q: Queryable, who: Member): Promise<Item[]> {
    const all = await q.query<Category>(
      `SELECT c.id, c.name, c.key, c.user_id AS "userId", k.kind, ec.envelope_id AS "envelopeId",
              (SELECT count(*)::int FROM envelope_categories x WHERE x.envelope_id = ec.envelope_id) AS together,
              (SELECT count(*)::int FROM bank_tx t WHERE t.category_id = c.id) AS spent
       FROM categories c LEFT JOIN envelope_categories ec ON ec.category_id = c.id
       LEFT JOIN category_kinds k ON k.category_id = c.id
       WHERE c.household_id = $1 AND ${seesCategory('c.id', '$2')} ORDER BY c.name`,
      [who.householdId, who.id],
    );
    const names = new Map(
      (
        await q.query<{ id: number; name: string }>(
          'SELECT id, name FROM envelopes WHERE household_id = $1',
          [who.householdId],
        )
      ).map((e) => [e.id, e.name]),
    );
    const crowded = all.filter((c) => (c.together ?? 0) > 1);
    const items: Item[] = [...new Set(crowded.map((c) => c.envelopeId!))].map((id) => ({
      id: `envelope:${id}`,
      name: names.get(id)!,
      key: null,
      categories: crowded.filter((c) => c.envelopeId === id),
    }));
    // Somebody made an own envelope on purpose, whatever its name; only a loose category is guessed by name.
    const free = all.filter((c) => (c.together ?? 0) <= 1 && (c.key || !c.envelopeId));
    for (const key of Object.keys(STARTING_CATEGORIES) as CategoryKey[]) {
      const categories = free.filter((c) => this.target(c) === key);
      if (categories.length > 1 || (categories[0] && categories[0].key !== key))
        items.push({ id: `start:${key}`, name: STARTING_CATEGORIES[key], key, categories });
    }
    return items;
  }

  /** Joins the accepted items of the proposal in one go. */
  @Writes()
  async join(who: Member, j: Join): Promise<void> {
    await this.db.tx(async (q) => {
      const items = (await this.items(q, who)).filter((i) => j.items.includes(i.id));
      if (items.length !== new Set(j.items).size)
        throw new ConflictException(problem('envelopes.joinChanged'));
      await this.apply(q, who, items);
    });
  }

  /** The categories that belong to these starting envelopes become them, when a home starts. */
  async joinInto(q: Queryable, who: Member, keys: CategoryKey[]): Promise<void> {
    const items = (await this.items(q, who)).filter(
      (i) => i.key !== null && (keys.includes(i.key) || i.key === 'fixed'),
    );
    await this.apply(q, who, items);
  }

  @Writes()
  async decline(who: Member): Promise<void> {
    await this.db.query('UPDATE households SET join_declined = true WHERE id = $1', [who.householdId]);
  }

  private async apply(q: Queryable, who: Member, items: Item[]) {
    if (!items.length) return;
    const undo: Undo[] = [];
    for (const i of items) undo.push(await this.one(q, who, i));
    await q.query(
      `INSERT INTO category_joins (household_id, data) VALUES ($1, $2::jsonb)
       ON CONFLICT (household_id) DO UPDATE SET data = excluded.data, made_at = now()`,
      [who.householdId, JSON.stringify(undo)],
    );
  }

  private async one(q: Queryable, who: Member, item: Item): Promise<Undo> {
    const rank = (c: Category) =>
      (c.key === item.key && item.key ? 2e9 : 0) + (c.envelopeId ? 1e9 : 0) + c.spent;
    const [keep, ...others] = [...item.categories].sort((a, b) => rank(b) - rank(a) || a.id - b.id);
    const gone = others.map((c) => c.id);
    const envelopeIds = [...new Set(item.categories.flatMap((c) => (c.envelopeId ? [c.envelopeId] : [])))];
    const all = [keep!.id, ...gone];

    const undo: Undo = {
      keep: { id: keep!.id, name: keep!.name, key: keep!.key, kind: keep!.kind },
      gone: [],
      envelopes: await q.query('SELECT * FROM envelopes WHERE id = ANY($1::bigint[])', [envelopeIds]),
      links: await q.query('SELECT * FROM envelope_categories WHERE category_id = ANY($1::bigint[])', [all]),
      plans: await q.query('SELECT * FROM envelope_plans WHERE envelope_id = ANY($1::bigint[])', [
        envelopeIds,
      ]),
      moves: await q.query(
        'SELECT * FROM envelope_moves WHERE from_envelope = ANY($1::bigint[]) OR to_envelope = ANY($1::bigint[])',
        [envelopeIds],
      ),
    };
    for (const c of others) {
      const ids = async (sql: string) =>
        (await q.query<{ id: number }>(sql, [keep!.id, c.id])).map((r) => Number(r.id));
      const move = (table: string) =>
        ids(`UPDATE ${table} SET category_id = $1 WHERE category_id = $2 RETURNING id`);
      undo.gone.push({
        id: c.id,
        name: c.name,
        key: c.key,
        userId: c.userId,
        kind: c.kind,
        tx: await move('bank_tx'),
        splits: await move('bank_tx_splits'),
        rules: await move('category_rules'),
        bills: await move('bills'),
        hide: await ids(
          'UPDATE hide_rules SET category_id = $1 WHERE category_id = $2 RETURNING user_id AS id',
        ),
        companies: (
          await q.query<{ kind: string }>(
            'UPDATE company_kinds SET category_id = $1 WHERE category_id = $2 RETURNING kind',
            [keep!.id, c.id],
          )
        ).map((r) => r.kind),
      });
    }

    await this.mergeEnvelopes(q, keep!, envelopeIds, item.key === 'fixed');
    await q.query('DELETE FROM categories WHERE id = ANY($1::bigint[])', [gone]);
    // A need or a want as most of the joined spending was, also where the new name would be guessed otherwise.
    const weight = (kind: string) =>
      item.categories
        .filter((c) => (c.kind ?? guessKind(c.name)) === kind)
        .reduce((s, c) => s + 1 + c.spent, 0);
    await q.query(
      `INSERT INTO category_kinds (category_id, kind) VALUES ($1, $2)
       ON CONFLICT (category_id) DO UPDATE SET kind = excluded.kind`,
      [keep!.id, weight('need') > weight('want') ? 'need' : 'want'],
    );
    await this.rename(q, who.householdId, keep!, item);
    return undo;
  }

  /** The category that stays gets one envelope with the amounts of all; payments need none, as they sum themselves. */
  private async mergeEnvelopes(q: Queryable, keep: Category, ids: number[], fixed: boolean) {
    if (!ids.length) return;
    if (fixed) {
      await q.query('DELETE FROM envelopes WHERE id = ANY($1::bigint[])', [ids]);
      return;
    }
    const target = keep.envelopeId ?? ids[0]!;
    const others = ids.filter((id) => id !== target);
    if (others.length) {
      const plans = await q.query<{ id: number; month: string; amount: number }>(
        `SELECT envelope_id AS id, to_char(month, 'YYYY-MM') AS month, amount FROM envelope_plans
         WHERE envelope_id = ANY($1::bigint[])`,
        [ids],
      );
      for (const month of new Set(plans.map((p) => p.month))) {
        const sum = ids.reduce(
          (s, id) =>
            s +
            amountAt(
              plans.filter((p) => p.id === id),
              month,
            ),
          0,
        );
        await q.query(
          `INSERT INTO envelope_plans (envelope_id, month, amount) VALUES ($1, $2::date, $3)
           ON CONFLICT (envelope_id, month) DO UPDATE SET amount = excluded.amount`,
          [target, `${month}-01`, sum],
        );
      }
      await q.query(
        `UPDATE envelope_moves SET
           from_envelope = CASE WHEN from_envelope = ANY($2::bigint[]) THEN $1 ELSE from_envelope END,
           to_envelope = CASE WHEN to_envelope = ANY($2::bigint[]) THEN $1 ELSE to_envelope END
         WHERE from_envelope = ANY($2::bigint[]) OR to_envelope = ANY($2::bigint[])`,
        [target, others],
      );
      await q.query('DELETE FROM envelope_moves WHERE from_envelope = $1 AND to_envelope = $1', [target]);
      await q.query('DELETE FROM envelopes WHERE id = ANY($1::bigint[])', [others]);
    }
    await q.query(
      `INSERT INTO envelope_categories (category_id, envelope_id) VALUES ($1, $2)
       ON CONFLICT (category_id) DO UPDATE SET envelope_id = excluded.envelope_id`,
      [keep.id, target],
    );
  }

  private async rename(q: Queryable, householdId: number, keep: Category, item: Item) {
    // Another category of that name, which the person may not know of, steps aside.
    await q.query(
      `UPDATE categories SET name = name || ' (' || id || ')' WHERE household_id = $1 AND name = $2 AND id <> $3`,
      [householdId, item.name, keep.id],
    );
    await q.query(
      `UPDATE categories SET name = $2, user_id = NULL,
              key = CASE WHEN $3::text IS NULL OR EXISTS (SELECT 1 FROM categories o WHERE o.household_id = $4
                                                            AND o.key = $3 AND o.id <> $1) THEN key ELSE $3 END
       WHERE id = $1`,
      [keep.id, item.name, item.key, householdId],
    );
    if (item.key !== null)
      await q.query(
        `UPDATE envelopes e SET name = $2 FROM envelope_categories ec WHERE ec.category_id = $1 AND e.id = ec.envelope_id
           AND NOT EXISTS (SELECT 1 FROM envelopes o WHERE o.household_id = e.household_id AND o.name = $2 AND o.id <> e.id)`,
        [keep.id, item.name],
      );
  }

  /** The last joining back: both categories with their transactions, rules, payments and envelopes. */
  @Writes()
  async undo(who: Member): Promise<void> {
    await this.db.tx(async (q) => {
      const [saved] = await q.query<{ data: Undo[] }>(
        'DELETE FROM category_joins WHERE household_id = $1 RETURNING data',
        [who.householdId],
      );
      if (!saved) throw new NotFoundException(problem('envelopes.joinUndoTooLate'));
      for (const u of saved.data.toReversed()) await this.back(q, who.householdId, u);
    });
  }

  private async back(q: Queryable, householdId: number, u: Undo) {
    const names = [u.keep.name, ...u.gone.map((g) => g.name)];
    const [taken] = await q.query<{ name: string }>(
      'SELECT name FROM categories WHERE household_id = $1 AND name = ANY($2::text[]) AND id <> $3',
      [householdId, names, u.keep.id],
    );
    const [keep] = await q.query('SELECT 1 FROM categories WHERE id = $1 AND household_id = $2', [
      u.keep.id,
      householdId,
    ]);
    if (taken || !keep) throw new ConflictException(problem('envelopes.joinUndoTooLate'));
    const kind = async (id: number, value: string | null) => {
      await q.query('DELETE FROM category_kinds WHERE category_id = $1', [id]);
      if (value) await q.query('INSERT INTO category_kinds (category_id, kind) VALUES ($1, $2)', [id, value]);
    };
    await q.query('UPDATE categories SET name = $2, key = $3 WHERE id = $1', [
      u.keep.id,
      u.keep.name,
      u.keep.key,
    ]);
    await kind(u.keep.id, u.keep.kind);
    for (const g of u.gone) {
      await q.query(
        `INSERT INTO categories (id, household_id, name, key, user_id) OVERRIDING SYSTEM VALUE
         VALUES ($1, $2, $3, $4, (SELECT id FROM users WHERE id = $5))`,
        [g.id, householdId, g.name, g.key, g.userId],
      );
      await kind(g.id, g.kind);
      // Only what is still where the joining put it: a choice made since then stays.
      const back = (table: string, ids: number[], column = 'id') =>
        q.query(
          `UPDATE ${table} SET category_id = $1 WHERE ${column} = ANY($2::bigint[]) AND category_id = $3`,
          [g.id, ids, u.keep.id],
        );
      await back('bank_tx', g.tx);
      await back('bank_tx_splits', g.splits);
      await back('category_rules', g.rules);
      await back('bills', g.bills);
      await back('hide_rules', g.hide, 'user_id');
      await q.query(
        'UPDATE company_kinds SET category_id = $1 WHERE household_id = $2 AND kind = ANY($3::text[]) AND category_id = $4',
        [g.id, householdId, g.companies ?? [], u.keep.id],
      );
    }
    if (!u.envelopes.length) return;
    const ids = u.envelopes.map((e) => e.id);
    await q.query('DELETE FROM envelope_categories WHERE category_id = $1', [u.keep.id]);
    const [other] = await q.query(
      'SELECT 1 FROM envelopes WHERE household_id = $1 AND name = ANY($2::text[]) AND NOT id = ANY($3::bigint[])',
      [householdId, u.envelopes.map((e) => e['name']), ids],
    );
    if (other) throw new ConflictException(problem('envelopes.joinUndoTooLate'));
    const rows = (table: string, list: unknown[], conflict: string) =>
      q.query(
        `INSERT INTO ${table} OVERRIDING SYSTEM VALUE SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)
         ON CONFLICT ${conflict}`,
        [JSON.stringify(list)],
      );
    await rows('envelopes', u.envelopes, '(id) DO UPDATE SET name = excluded.name');
    await q.query('DELETE FROM envelope_plans WHERE envelope_id = ANY($1::bigint[])', [ids]);
    await rows('envelope_plans', u.plans, 'DO NOTHING');
    await q.query('DELETE FROM envelope_moves WHERE id = ANY($1::bigint[])', [u.moves.map((m) => m['id'])]);
    await rows('envelope_moves', u.moves, 'DO NOTHING');
    await rows('envelope_categories', u.links, 'DO NOTHING');
  }
}

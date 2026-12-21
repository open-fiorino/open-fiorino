import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { CategoriesService } from '../bank/categories.service.js';
import { COMPANIES, categoryOf } from '../bank/companies.js';
import { categoryProposer, normalizeText, suggestPattern } from '../bank/engine.js';
import { habits, shopKey } from '../bank/habits.js';
import {
  Access,
  countedTx,
  inPln,
  type Member,
  personalRow,
  ruleHidden,
  type Scope,
  seenTx,
  seesPersonal,
  Writes,
} from '../common/access.js';
import { monthRange } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';
import { month } from '../common/zod.js';
import { Db, type Queryable } from '../db/db.service.js';
import { problem, tr } from '../i18n/texts.js';
import { EnvelopesService } from './envelopes.service.js';

const word = z
  .string({ error: tr('envelopes.giveShop') })
  .trim()
  .min(1, tr('envelopes.giveShop'))
  .max(60);
export const Word = z.object({ word });
export const Assign = z.object({
  month,
  key: z.string().min(1).max(300),
  envelopeId: z.number().int().positive(),
});
export const Forget = z.object({ key: z.string().min(1).max(300) });
export type Assign = z.infer<typeof Assign>;

const UNSPLIT = 'NOT EXISTS (SELECT 1 FROM bank_tx_splits s WHERE s.tx_id = t.id)';
const EXAMPLES = 6;
const RECENT = 5;

interface Tx {
  id: number;
  accountId: number;
  date: string;
  description: string;
  counterparty: string;
  counterAccount: string;
  categoryId: number | null;
  amount: number;
}
const TX = `t.id, t.account_id AS "accountId", t.date, t.description, t.counterparty,
  t.counter_account AS "counterAccount", t.category_id AS "categoryId"`;

/** The shortest of the names a shop goes by in transactions. */
const label = (txs: Tx[]) =>
  txs.map((t) => t.counterparty || t.description).reduce((a, b) => (b.length < a.length ? b : a));

/** Which shops go to which envelope: words of the home, shops learned from choices by hand, and ones nobody assigned. */
@Injectable()
export class ShopsService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly envelopes: EnvelopesService,
    private readonly categorizing: CategoriesService,
  ) {}

  /** What goes to an envelope by itself, and its last purchases. */
  async of(who: Member, envelopeId: number) {
    const scope = await this.access.scope(who);
    const categories = await this.categories(this.db, who, envelopeId);
    const [words, chosen, recent, byKey] = await Promise.all([
      this.db.query<{ id: number; pattern: string }>(
        `SELECT r.id, r.pattern FROM category_rules r WHERE r.household_id = $1 AND r.category_id = ANY($2::bigint[])
           AND NOT ${ruleHidden('r', '$3')} ORDER BY r.pattern`,
        [who.householdId, categories, who.id],
      ),
      this.chosen(scope),
      this.db.query<Tx & { currency: string }>(
        `SELECT ${TX}, t.amount, a.currency FROM ${seenTx('$3')} t JOIN bank_accounts a ON a.id = t.account_id
         WHERE t.account_id = ANY($1::bigint[]) AND t.category_id = ANY($2::bigint[]) AND NOT t.transfer
           AND NOT ${personalRow('t')} AND ${UNSPLIT} ORDER BY t.date DESC, t.id DESC LIMIT ${RECENT}`,
        [scope.home(), categories, who.id],
      ),
      this.starting(this.db, who.householdId),
    ]);
    const learned = habits(chosen.map((c) => ({ key: c.key, categoryId: c.categoryId! })));
    const own = new Set(words.map((w) => w.pattern));
    return {
      words,
      learned: [...learned]
        .filter(([key, c]) => categories.includes(c) && !own.has(key))
        .map(([key]) => ({ key, name: label(chosen.filter((c) => c.key === key)) }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pl')),
      examples: COMPANIES.filter((c) => categories.includes(categoryOf(c.kind, byKey) ?? 0))
        .slice(0, EXAMPLES)
        .map((c) => c.name),
      recent: recent.map((t) => ({
        id: t.id,
        date: t.date,
        name: t.counterparty || t.description,
        amount: t.amount,
        currency: t.currency,
        canChange: scope.allows('bank', t.accountId, 'write'),
      })),
    };
  }

  /** A word that leads to this envelope from now on, also when it led to another one. */
  @Writes()
  async add(who: Member, envelopeId: number, text: string) {
    const pattern = normalizeText(text);
    if (!pattern) throw new BadRequestException(problem('bank.giveRuleWord'));
    return this.db.tx(async (q) => {
      const [categoryId] = await this.categories(q, who, envelopeId);
      const rule = await this.rule(q, who.householdId, pattern, categoryId!);
      await this.categorizing.apply(q, who.householdId);
      return rule;
    });
  }

  private async rule(q: Queryable, householdId: number, pattern: string, categoryId: number) {
    const [before] = await q.query<{ envelopeId: number | null; name: string }>(
      `SELECT e.id AS "envelopeId", coalesce(e.name, c.name) AS name FROM category_rules r
       JOIN categories c ON c.id = r.category_id LEFT JOIN envelope_categories ec ON ec.category_id = c.id
       LEFT JOIN envelopes e ON e.id = ec.envelope_id
       WHERE r.household_id = $1 AND r.pattern = $2 AND r.category_id <> $3`,
      [householdId, pattern, categoryId],
    );
    const [row] = await q.query<{ id: number }>(
      `INSERT INTO category_rules (household_id, pattern, category_id) VALUES ($1, $2, $3)
       ON CONFLICT (household_id, pattern) DO UPDATE SET category_id = excluded.category_id, created_at = now()
       RETURNING id`,
      [householdId, pattern, categoryId],
    );
    return { id: row!.id, pattern, from: before ?? null };
  }

  /** A shop learned from choices by hand is forgotten; its transactions keep their categories. */
  @Writes()
  async forget(who: Member, key: string): Promise<void> {
    const chosen = (await this.chosen(await this.access.scope(who))).filter((c) => c.key === key);
    await this.db.query('UPDATE bank_tx SET chosen_at = NULL WHERE id = ANY($1::bigint[])', [
      chosen.map((c) => c.id),
    ]);
  }

  /** Shops of a month in no envelope, the most money first, each with the envelope it most likely belongs to. */
  async loose(who: Member, m: string) {
    const scope = await this.access.scope(who);
    const { txs, inside, envelopeOf } = await this.outside(this.db, scope, m);
    const history = await this.db.query<Tx & { categoryId: number }>(
      `SELECT ${TX}, 0 AS amount FROM ${seenTx('$2')} t
       WHERE t.account_id = ANY($1::bigint[]) AND t.category_id = ANY($3::bigint[]) AND NOT ${personalRow('t')}`,
      [scope.home(), who.id, [...envelopeOf.keys()]],
    );
    const propose = categoryProposer(history);
    const shops = [...Map.groupBy(txs, keyOf)].map(([key, all]) => {
      const category = propose(all[0]!);
      return {
        key,
        name: label(all),
        amount: fromGrosze(all.reduce((s, t) => s - grosze(t.amount), 0)),
        count: all.length,
        likely: (category !== null && envelopeOf.get(category)) || null,
      };
    });
    return { month: m, items: shops.sort((a, b) => b.amount - a.amount), categories: inside.length };
  }

  /**
   * An unknown shop goes to an envelope: with a word for the next purchases, and with its earlier ones that are in no
   * envelope. `before`: what those were, to take it back.
   */
  @Writes()
  async assign(who: Member, a: Assign) {
    const scope = await this.access.scope(who);
    return this.db.tx(async (q) => {
      const [categoryId] = await this.categories(q, who, a.envelopeId);
      const { txs } = await this.outside(q, scope, a.month);
      const sample = txs.find((t) => keyOf(t) === a.key);
      if (!sample) throw new NotFoundException(problem('envelopes.noShop'));
      const pattern = suggestPattern(sample.description, sample.counterparty);
      const rule = await this.rule(q, who.householdId, pattern, categoryId!);
      const all = (await this.outside(q, scope, null)).txs.filter(
        (t) => keyOf(t) === a.key && scope.whole.allows('bank', t.accountId, 'write'),
      );
      await q.query(
        `UPDATE bank_tx SET category_id = $2, category_by = 'rule', chosen_at = NULL WHERE id = ANY($1::bigint[])`,
        [all.map((t) => t.id), categoryId],
      );
      return {
        rule: rule.id,
        name: label(all.length ? all : [sample]),
        count: all.length,
        before: all.flatMap((t) => (t.categoryId === null ? [] : [{ id: t.id, categoryId: t.categoryId }])),
      };
    });
  }

  /** Spending of a month (or ever) that no envelope and no regular payment takes. */
  private async outside(q: Queryable, scope: Scope, m: string | null) {
    const book = await this.envelopes.places(q, scope, m);
    const { from, to } = m ? monthRange(m) : { from: '1900-01-01', to: '2200-01-01' };
    const txs = await q.query<Tx>(
      `SELECT ${TX}, ${inPln('t', '$4')} AS amount FROM ${countedTx('$4')} t
       WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer AND t.amount < 0 AND t.date BETWEEN $2::date AND $3::date
         AND NOT ${personalRow('t')} AND ${UNSPLIT} AND ${inPln('t', '$4')} IS NOT NULL
         AND (t.category_id IS NULL OR t.category_id <> ALL ($5::bigint[])) AND t.id <> ALL ($6::bigint[])
       ORDER BY t.date DESC, t.id DESC`,
      [scope.home(), from, to, scope.member.id, book.inside, book.claimed],
    );
    return { ...book, txs };
  }

  /** Transactions somebody chose a category for, the newest choice first, with the key of their shop. */
  private async chosen(scope: Scope) {
    const rows = await this.db.query<Tx>(
      `SELECT ${TX}, t.amount FROM ${seenTx('$2')} t
       WHERE t.account_id = ANY($1::bigint[]) AND t.chosen_at IS NOT NULL AND t.category_id IS NOT NULL AND NOT t.transfer
         AND NOT ${personalRow('t')} AND ${UNSPLIT} ORDER BY t.chosen_at DESC, t.id DESC`,
      [scope.home(), scope.member.id],
    );
    return rows.flatMap((t) => {
      const key = shopKey(t);
      return key ? [{ ...t, key }] : [];
    });
  }

  private async starting(q: Queryable, householdId: number) {
    const rows = await q.query<{ id: number; key: string }>(
      'SELECT id, key FROM categories WHERE household_id = $1 AND key IS NOT NULL',
      [householdId],
    );
    return new Map(rows.map((r) => [r.key, r.id]));
  }

  /** The categories of an envelope the member sees; 404 for any other. */
  private async categories(q: Queryable, who: Member, envelopeId: number): Promise<number[]> {
    const rows = await q.query<{ id: number | null }>(
      `SELECT ec.category_id AS id FROM envelopes e LEFT JOIN envelope_categories ec ON ec.envelope_id = e.id
       WHERE e.id = $1 AND e.household_id = $2 AND ${seesPersonal('e.user_id', who)} ORDER BY ec.category_id`,
      [envelopeId, who.householdId],
    );
    const ids = rows.flatMap((r) => (r.id === null ? [] : [r.id]));
    if (!ids.length) throw new NotFoundException(problem('envelopes.noEnvelope'));
    return ids;
  }
}

/** One shop also when nothing tells it: then only the very same words. */
const keyOf = (t: Tx) => shopKey(t) ?? `text ${normalizeText(`${t.description} ${t.counterparty}`) || t.id}`;

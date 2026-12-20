import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Access,
  hiddenFrom,
  Imports,
  originHidden,
  type Level,
  maybeDuplicate,
  type Member,
  personalRow,
  type Scope,
  seenTransfer,
  seenTx,
  withoutNumbers,
  Writes,
} from '../common/access.js';
import { filter, Lists, type ListQuery, type ListSpec } from '../common/list.js';
import { accountRemoval, removeKept, restoreKept } from '../common/removal.js';
import { Db, type Queryable } from '../db/db.service.js';
import { PriceSync } from '../prices/price-sync.service.js';
import { z } from 'zod';
import {
  categorize,
  cleanTags,
  DEFAULT_CATEGORIES,
  DEFAULT_RULES,
  normalizeText,
  proposeCategory,
  type Rule,
  splitError,
  type SplitPart,
  suggestPattern,
  withOccurrence,
} from './engine.js';
import {
  type ColumnMapping,
  parseStatements,
  previewGrid,
  sameAccount,
  type Statement,
  StatementFormatError,
} from './parsers/index.js';
import { adoptAccounts } from '../loans/adopt.js';
import { loanIn } from '../loans/history.js';
import { PrivacyService } from './privacy.service.js';
import { detectTransfers } from './transfers.js';
import { problem, tr } from '../i18n/texts.js';

const UNSPLIT = 'NOT EXISTS (SELECT 1 FROM bank_tx_splits s WHERE s.tx_id = t.id)';
export const TAG_LENGTH = 30;

/** Who a transaction is hidden from and until when, for the people who still see it; null when it is not hidden. */
const PRIVACY = `(SELECT json_build_object('by', min(b.name), 'byId', min(h.hidden_by), 'until', min(h.until),
    'from', json_agg(json_build_object('id', u.id, 'name', u.name) ORDER BY u.name))
  FROM tx_hidden h JOIN users u ON u.id = h.user_id JOIN users b ON b.id = h.hidden_by
  WHERE h.tx_id = t.id AND (h.until IS NULL OR h.until > current_date) HAVING count(*) > 0)`;

const KIND = `CASE WHEN t.transfer THEN 'transfer' WHEN t.amount < 0 THEN 'expense' ELSE 'income' END`;

export const TRANSACTIONS: ListSpec = {
  select: `t.id, t.date, t.amount, t.description, t.counterparty, t.source, t.transfer,
           t.transfer_by AS "transferBy", t.category_id AS "categoryId", c.name AS category,
           t.category_by AS "categoryBy", t.account_id AS "accountId", a.name AS account, a.currency,
           pln(t) AS pln, t.note, t.tags,
           (SELECT coalesce(json_agg(json_build_object('categoryId', s.category_id, 'category', sc.name,
                   'amount', s.amount) ORDER BY s.id), '[]')
            FROM bank_tx_splits s JOIN categories sc ON sc.id = s.category_id WHERE s.tx_id = t.id) AS splits,
           CASE WHEN NOT t.not_duplicate THEN
             (SELECT json_build_object('id', d.id, 'description', ${withoutNumbers('d.description', 'viewer.id')}, 'file', i.filename,
                     'source', d.source)
              FROM bank_tx d LEFT JOIN imports i ON i.id = d.import_id
              WHERE d.account_id = t.account_id AND d.date = t.date AND d.amount = t.amount AND d.id < t.id
                AND d.import_id IS DISTINCT FROM t.import_id
                AND NOT tx_hidden_from(d.id, viewer.id)
              ORDER BY d.id LIMIT 1) END AS duplicate,
           ${personalRow('t')} AS personal, ${PRIVACY} AS privacy`,
  from: (s) =>
    `${s.bankTx()} t CROSS JOIN (SELECT ${s.viewer()} AS id) viewer
     JOIN bank_accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id`,
  scope: (s) => s.accounts('bank', 't.account_id'),
  key: 't.id',
  sort: {
    date: 't.date',
    amount: 'coalesce(pln(t), t.amount)',
    pln: 'pln(t)',
    name: "lower(coalesce(nullif(t.description, ''), t.counterparty))",
    account: 'lower(a.name)',
    category: 'lower(c.name)',
  },
  defaultSort: '-date',
  search: ['t.description', 't.counterparty', 'c.name', 't.note', "array_to_string(t.tags, ' ')"],
  filters: {
    account: filter.id('t.account_id'),
    category: {
      schema: z.coerce.number().int().positive(),
      sql: '?::bigint IN (SELECT p.category_id FROM bank_tx_parts p WHERE p.tx_id = t.id)',
    },
    uncategorized: filter.flag(`t.category_id IS NULL AND ${UNSPLIT} AND NOT ${personalRow('t')}`),
    noEnvelope: filter.flag(
      `EXISTS (SELECT 1 FROM bank_tx_parts p WHERE p.tx_id = t.id
         AND NOT EXISTS (SELECT 1 FROM envelope_categories ec WHERE ec.category_id = p.category_id))`,
    ),
    tag: { schema: z.string().trim().min(1).max(TAG_LENGTH), sql: '?::text = ANY(t.tags)' },
    kind: filter.oneOf(KIND, ['expense', 'income', 'transfer']),
    from: filter.dateFrom('t.date'),
    to: filter.dateTo('t.date'),
    min: filter.min('abs(t.amount)'),
    max: filter.max('abs(t.amount)'),
  },
};

const COUNTED = `NOT t.transfer AND NOT ${maybeDuplicate('t.id', 'viewer.id')}`;
const TOTALS = `coalesce(sum(-pln(t)) FILTER (WHERE ${COUNTED} AND t.amount < 0), 0) AS expenses,
  coalesce(sum(pln(t)) FILTER (WHERE ${COUNTED} AND t.amount > 0), 0) AS income,
  count(*) AS count, count(*) FILTER (WHERE t.transfer) AS transfers,
  count(*) FILTER (WHERE a.currency <> 'PLN') AS "foreign",
  count(*) FILTER (WHERE ${COUNTED} AND pln(t) IS NULL) AS "noRate",
  count(*) FILTER (WHERE NOT t.transfer AND ${maybeDuplicate('t.id', 'viewer.id')}) AS duplicates`;

const PREVIEW_ROWS = 100;
const PROPOSALS = 20;

export type BulkAction =
  { categoryId: number | null } | { tag: string } | { transfer: boolean } | { remove: true };
export interface TransactionPatch {
  categoryId?: number | null;
  rule?: string;
  transfer?: boolean;
  note?: string;
  tags?: string[];
  split?: SplitPart[] | null;
  notDuplicate?: boolean;
}
const NOT_YOURS = tr('bank.notYourStatement');

export interface Upload {
  name: string;
  data: Uint8Array;
}
export interface Target {
  accountId?: number;
  accountName?: string;
}

export interface BankAccountView {
  id: number;
  name: string;
  bank: string;
  number: string;
  currency: string;
  cash: boolean;
  balanceDate: string | null;
  balanceSource: 'file' | 'manual' | null;
  balance: number | null;
  /** Today's PLN per one unit of the account currency; null while the NBP rate is not stored. */
  rate: number | null;
  /** Null when only the balance may be seen. */
  count: number | null;
  level: Level;
  canChange: boolean;
  /** Files may go to it: own, shared, or the administrator's to change. */
  canUpload: boolean;
  /** The account of a business: outside the household budget. */
  business: boolean;
}

interface Account {
  id: number;
  name: string;
  number: string;
  balanceDate: string | null;
}

/** `mBank …0001`, or with the name from a file without a number: `Revolut Bieżące PLN`. */
const accountName = (s: Statement) =>
  [s.bankName, s.account ? `…${s.account.slice(-4)}` : s.label].filter(Boolean).join(' ').slice(0, 60);

function partOf(statements: Statement[], part: number): Statement {
  const one = statements[part];
  if (!one) throw new BadRequestException(problem('bank.noSuchPart'));
  return one;
}

@Injectable()
export class BankService {
  constructor(
    private readonly db: Db,
    private readonly lists: Lists,
    private readonly access: Access,
    private readonly sync: PriceSync,
    private readonly privacy: PrivacyService,
  ) {}

  /** Months with any transaction the person sees, for picking one. */
  async months(m: Member): Promise<string[]> {
    const every = { page: 1, pageSize: 1, sort: '-date', filters: {} };
    const rows = await this.lists.groups<{ month: string }>(
      TRANSACTIONS,
      m,
      every,
      `to_char(t.date, 'YYYY-MM') AS month`,
      '1',
    );
    return rows.map((r) => r.month);
  }

  async transactions(m: Member | Scope, query: ListQuery) {
    const scope = await this.scopeOf(m);
    const page = await this.lists.page<{
      description: string;
      counterparty: string;
      accountId: number;
      amount: number;
      personal: boolean;
    }>(TRANSACTIONS, scope, query);
    return {
      ...page,
      items: page.items.map((t) => ({
        ...t,
        pattern: suggestPattern(t.description, t.counterparty),
        canChange: !t.personal && scope.allows('bank', t.accountId, 'write'),
        canHide: !t.personal && t.amount < 0 && scope.allows('bank', t.accountId, 'upload'),
      })),
    };
  }

  totals(m: Member | Scope, query: ListQuery) {
    return this.lists.totals<{
      expenses: number;
      income: number;
      count: number;
      transfers: number;
      foreign: number;
      noRate: number;
      duplicates: number;
    }>(TRANSACTIONS, m, query, TOTALS);
  }

  /** Expenses and income per month (`YYYY-MM`) over everything the same query would list. */
  monthly(m: Member | Scope, query: ListQuery) {
    return this.lists.groups<{ month: string; expenses: number; income: number; count: number }>(
      TRANSACTIONS,
      m,
      query,
      `to_char(t.date, 'YYYY-MM') AS month,
       coalesce(sum(-pln(t)) FILTER (WHERE ${COUNTED} AND t.amount < 0), 0) AS expenses,
       coalesce(sum(pln(t)) FILTER (WHERE ${COUNTED} AND t.amount > 0), 0) AS income,
       count(*) FILTER (WHERE NOT ${maybeDuplicate('t.id', 'viewer.id')}) AS count`,
      `to_char(t.date, 'YYYY-MM')`,
    );
  }

  /** Accounts seen at least by their balance; the number of transactions only with the whole account. */
  async accounts(m: Member | Scope): Promise<BankAccountView[]> {
    const scope = await this.scopeOf(m);
    const rows = await this.db.query<Omit<BankAccountView, 'level' | 'canChange' | 'canUpload' | 'business'>>(
      `SELECT a.id, a.name, a.bank, a.number, a.currency, a.cash,
              a.balance_date AS "balanceDate", a.balance_source AS "balanceSource",
              CASE WHEN a.balance IS NULL THEN NULL ELSE a.balance + coalesce(
                (SELECT sum(t.amount) FROM bank_tx t WHERE t.account_id = a.id AND t.date > a.balance_date), 0)
              END AS balance,
              (SELECT count(*) FROM ${seenTx('$2')} t WHERE t.account_id = a.id) AS count,
              fx_rate(a.currency, current_date) AS rate
       FROM bank_accounts a WHERE a.id = ANY($1::bigint[]) ORDER BY a.cash, a.name, a.id`,
      [scope.ids('bank', 'balance'), scope.member.id],
    );
    return rows.map((a) => {
      const level = scope.level('bank', a.id);
      return {
        ...a,
        count: level === 'full' ? a.count : null,
        level,
        canChange: scope.allows('bank', a.id, 'write'),
        canUpload: scope.allows('bank', a.id, 'upload'),
        business: scope.isBusiness(a.id),
      };
    });
  }

  @Writes()
  async createAccount(m: Member, name: string, currency: string) {
    return this.db.one(
      `INSERT INTO bank_accounts (household_id, user_id, name, currency) VALUES ($1, $2, $3, $4)
       RETURNING id, name, currency`,
      [m.householdId, m.id, name, currency],
    );
  }

  async accountRemoval(m: Member, id: number) {
    const scope = await this.access.scope(m);
    scope.need('bank', id, 'write');
    return accountRemoval(this.db, scope.whole, id);
  }

  /** Kept for a day with everything that hung on it. */
  @Writes()
  async removeAccount(m: Member, id: number): Promise<void> {
    (await this.access.scope(m)).need('bank', id, 'write');
    await this.db.tx(async (q) => {
      await removeKept(q, m, 'bank_accounts', id);
      // The other side of its own transfers counts as spending or income without it, and back.
      await detectTransfers(q, m.householdId, true);
    });
  }

  @Writes()
  async restoreAccount(m: Member, id: number): Promise<void> {
    await this.db.tx(async (q) => {
      const done = await restoreKept(q, m, 'bank_accounts', id);
      if (done === 'missing') throw new NotFoundException(problem('common.nothingToRestore'));
      if (done === 'taken') throw new ConflictException(problem('common.accountAddedAgain'));
      // The other side of its own transfers counts as spending or income without it, and back.
      await detectTransfers(q, m.householdId, true);
    });
  }

  @Writes()
  async updateAccount(
    m: Member,
    accountId: number,
    patch: { name?: string; balance?: number; balanceDate?: string },
  ): Promise<void> {
    (await this.access.scope(m)).need('bank', accountId, 'write');
    const setBalance = patch.balance !== undefined;
    await this.db.query(
      `UPDATE bank_accounts SET name = coalesce($2, name),
         balance = CASE WHEN $3 THEN $4::numeric ELSE balance END,
         balance_date = CASE WHEN $3 THEN $5::date ELSE balance_date END,
         balance_source = CASE WHEN $3 THEN 'manual' ELSE balance_source END,
         manual_balance = CASE WHEN $3 THEN $4::numeric ELSE manual_balance END,
         manual_date = CASE WHEN $3 THEN $5::date ELSE manual_date END,
         manual_at = CASE WHEN $3 THEN now() ELSE manual_at END
       WHERE id = $1`,
      [accountId, patch.name ?? null, setBalance, patch.balance ?? null, patch.balanceDate ?? null],
    );
  }

  async categories(m: Member) {
    await this.db.tx((q) => this.setup(q, m.householdId));
    return this.db.query('SELECT id, name FROM categories WHERE household_id = $1 ORDER BY name', [
      m.householdId,
    ]);
  }

  @Writes()
  async createCategory(m: Member, name: string) {
    await this.db.tx((q) => this.setup(q, m.householdId));
    const row = await this.db.one(
      `INSERT INTO categories (household_id, name) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id, name`,
      [m.householdId, name],
    );
    if (!row) throw new BadRequestException(problem('bank.categoryExists'));
    return row;
  }

  rules(m: Member) {
    return this.db.query(
      `SELECT r.id, r.pattern, r.category_id AS "categoryId", c.name AS category FROM category_rules r
       JOIN categories c ON c.id = r.category_id WHERE r.household_id = $1 AND NOT ${originHidden('r', '$2')} ORDER BY r.pattern`,
      [m.householdId, m.id],
    );
  }

  @Writes()
  async removeRule(m: Member, id: number): Promise<void> {
    await this.db.tx(async (q) => {
      const [row] = await q.query(
        `DELETE FROM category_rules r WHERE id = $1 AND household_id = $2
           AND NOT ${originHidden('r', '$3')} RETURNING id`,
        [id, m.householdId, m.id],
      );
      if (!row) throw new NotFoundException(problem('bank.noRule'));
      await this.recategorize(q, m.householdId);
    });
  }

  /** What a file would bring, without saving it. `needsMapping` when the layout is unknown. */
  async preview(
    m: Member,
    file: Upload,
    o: { mapping?: ColumnMapping; accountId?: number; part?: number } = {},
  ) {
    const { mapping, accountId, part = 0 } = o;
    const loan = mapping ? null : loanIn(file);
    // The history of a loan goes to a loan, so the page asks which one.
    if (loan) return { needsMapping: false as const, loan };
    const statements = this.read(file, mapping);
    if (!statements) {
      // Columns can be pointed at in a text file only.
      if (file.data[0] === 0x50 && file.data[1] === 0x4b)
        throw new BadRequestException(problem('bank.unknownWorkbook'));
      return { needsMapping: true as const, grid: previewGrid(file.data) };
    }
    const statement = partOf(statements, part);
    const scope = await this.access.scope(m);
    await this.db.tx((q) => this.setup(q, m.householdId));
    const rows = withOccurrence(statement.rows);
    const account = await this.matchAccount(this.db, scope, statement, rows, accountId);
    const existing = account
      ? await this.db.query<{ fingerprint: string; occurrence: number }>(
          `SELECT fingerprint, occurrence FROM bank_tx WHERE account_id = $1 AND fingerprint = ANY($2::text[])
           UNION ALL
           SELECT fingerprint, occurrence FROM bank_tx_removed WHERE account_id = $1 AND fingerprint = ANY($2::text[])`,
          [account.id, rows.map((r) => r.fingerprint)],
        )
      : [];
    const known = new Set(existing.map((e) => `${e.fingerprint}:${e.occurrence}`));
    const rules = await this.loadRules(this.db, m.householdId);
    const names = new Map(
      (
        await this.db.query<{ id: number; name: string }>(
          'SELECT id, name FROM categories WHERE household_id = $1',
          [m.householdId],
        )
      ).map((c) => [c.id, c.name]),
    );
    const marked = rows.map((r) => ({
      date: r.date,
      amount: r.amount,
      description: r.description,
      counterparty: r.counterparty,
      duplicate: known.has(`${r.fingerprint}:${r.occurrence}`),
      category: names.get(categorize(r.description, r.counterparty, rules) ?? 0) ?? null,
    }));
    const duplicates = marked.filter((r) => r.duplicate).length;
    return {
      needsMapping: false as const,
      bank: statement.bank,
      bankName: statement.bankName,
      /** Accounts in the file; each is saved on its own. */
      parts: statements.length,
      name: accountName(statement),
      account: statement.account,
      currency: statement.currency,
      accountId: account?.id ?? null,
      dateFrom: rows[0].date,
      dateTo: rows.at(-1)!.date,
      count: rows.length,
      duplicates,
      closingBalance: statement.closingBalance,
      warnings: [...statement.warnings, ...this.numberMismatch(account, statement)],
      rows: marked.slice(-PREVIEW_ROWS).reverse(),
    };
  }

  @Imports()
  async import(m: Member, file: Upload, target: Target & { part?: number }, mapping?: ColumnMapping) {
    const statements = this.read(file, mapping);
    if (!statements) throw new BadRequestException(problem('bank.layoutUnknown'));
    const statement = partOf(statements, target.part ?? 0);
    const rows = withOccurrence(statement.rows);
    const scope = await this.access.scope(m);
    const result = await this.db.tx(async (q) => {
      await this.setup(q, m.householdId);
      const account = await this.resolveAccount(q, scope, statement, rows, target);
      const dateFrom = rows[0].date;
      const dateTo = rows.at(-1)!.date;
      const [imp] = await q.query<{ id: number }>(
        `INSERT INTO imports (household_id, user_id, bank_account_id, kind, filename, date_from, date_to,
                              closing_balance, closing_date)
         VALUES ($1, $2, $3, 'bank', $4, $5, $6, $7, $8) RETURNING id`,
        [
          m.householdId,
          m.id,
          account.id,
          file.name.slice(0, 200),
          dateFrom,
          dateTo,
          statement.closingBalance?.amount ?? null,
          statement.closingBalance?.date ?? null,
        ],
      );
      const added = await q.query<{ id: number }>(
        `INSERT INTO bank_tx (account_id, import_id, source, fingerprint, occurrence, date, amount,
                              description, counterparty, counter_account)
         SELECT $1, $2, 'file', x.fingerprint, x.occurrence, x.date, x.amount,
                x.description, x.counterparty, x."counterAccount"
         FROM jsonb_to_recordset($3::jsonb) AS x(fingerprint text, occurrence int, date date, amount numeric,
                description text, counterparty text, "counterAccount" text)
         WHERE NOT EXISTS (SELECT 1 FROM bank_tx_removed r WHERE r.account_id = $1
                             AND r.fingerprint = x.fingerprint AND r.occurrence = x.occurrence)
         ON CONFLICT DO NOTHING RETURNING id`,
        [account.id, imp.id, JSON.stringify(rows)],
      );
      const warnings = [...statement.warnings, ...this.numberMismatch(account, statement)];
      const closing = statement.closingBalance;
      if (closing && (!account.balanceDate || closing.date >= account.balanceDate)) {
        await q.query(
          `UPDATE bank_accounts SET balance = $2, balance_date = $3, balance_source = 'file' WHERE id = $1`,
          [account.id, closing.amount, closing.date],
        );
      }
      await q.query('UPDATE imports SET rows_new = $2, rows_dup = $3, warnings = $4 WHERE id = $1', [
        imp.id,
        added.length,
        rows.length - added.length,
        JSON.stringify(warnings),
      ]);
      await this.recategorize(
        q,
        m.householdId,
        added.map((a) => a.id),
      );
      await this.privacy.hideByRule(
        q,
        m.householdId,
        added.map((a) => a.id),
        m.id,
      );
      await adoptAccounts(q, m.householdId);
      const marked = await detectTransfers(q, m.householdId);
      const [{ transfers }] = await q.query<{ transfers: number }>(
        `SELECT count(*)::int AS transfers FROM bank_tx t
         WHERE t.id = ANY($1::bigint[]) AND t.account_id = ANY($2::bigint[]) AND ${seenTransfer('t', '$3')}`,
        [marked, [...scope.ids('bank', 'full'), account.id], m.id],
      );
      return {
        id: imp.id,
        accountId: account.id,
        accountName: account.name,
        rowsNew: added.length,
        rowsDup: rows.length - added.length,
        transfers,
        dateFrom,
        dateTo,
        warnings,
      };
    });
    void this.sync.run();
    return result;
  }

  @Writes()
  async add(
    m: Member,
    item: {
      accountId?: number;
      date: string;
      amount: number;
      description: string;
      categoryId?: number | null;
    },
    dryRun = false,
  ) {
    const scope = await this.access.scope(m);
    if (item.accountId) scope.need('bank', item.accountId, 'write');
    const result = await this.db.tx(async (q) => {
      await this.setup(q, m.householdId);
      const accountId = item.accountId ?? (await this.cashAccount(q, scope));
      if (item.categoryId) await this.ownCategory(q, m.householdId, item.categoryId);
      const [row] = await q.query<{ id: number }>(
        `INSERT INTO bank_tx (account_id, source, fingerprint, date, amount, description, category_id, category_by)
         VALUES ($1, 'manual', $2, $3, $4, $5, $6, CASE WHEN $6::bigint IS NULL THEN NULL ELSE 'user' END)
         RETURNING id`,
        [
          accountId,
          `manual:${randomUUID()}`,
          item.date,
          item.amount,
          item.description,
          item.categoryId ?? null,
        ],
      );
      if (!item.categoryId) await this.recategorize(q, m.householdId, [row.id]);
      await this.privacy.hideByRule(q, m.householdId, [row.id], m.id);
      await detectTransfers(q, m.householdId);
      const [saved] = await q.query<{ categoryId: number | null; transfer: boolean }>(
        `SELECT category_id AS "categoryId", ${seenTransfer('t', '$2')} AS transfer FROM bank_tx t WHERE id = $1`,
        [row.id, m.id],
      );
      return { id: row.id, accountId, ...saved };
    }, dryRun);
    if (!dryRun) void this.sync.run();
    return result;
  }

  @Writes()
  async remove(m: Member, id: number): Promise<void> {
    await this.bulk(m, [id], { remove: true });
  }

  /** One change for many transactions at once; all of them must be the member's to change. */
  @Writes()
  async bulk(m: Member, ids: number[], action: BulkAction): Promise<{ changed: number }> {
    const scope = await this.access.scope(m);
    return this.db.tx(async (q) => {
      await this.writable(q, scope, ids, m.id);
      if ('categoryId' in action) {
        const changed = await this.setCategories(
          q,
          m.householdId,
          ids.map((id) => ({ id, categoryId: action.categoryId })),
        );
        await this.privacy.hideByRule(q, m.householdId, ids, m.id, true);
        return { changed };
      }
      if ('tag' in action) {
        const rows = await q.query(
          `UPDATE bank_tx SET tags = tags || $2::text WHERE id = ANY($1::bigint[])
             AND NOT EXISTS (SELECT 1 FROM unnest(tags) x WHERE lower(x) = lower($2)) RETURNING id`,
          [ids, action.tag.trim()],
        );
        return { changed: rows.length };
      }
      if ('transfer' in action) {
        const rows = await q.query(
          `UPDATE bank_tx SET transfer = $2, transfer_by = 'user', transfer_account_id = NULL
           WHERE id = ANY($1::bigint[]) RETURNING id`,
          [ids, action.transfer],
        );
        return { changed: rows.length };
      }
      await q.query(
        `INSERT INTO bank_tx_removed (account_id, fingerprint, occurrence)
         SELECT account_id, fingerprint, occurrence FROM bank_tx WHERE id = ANY($1::bigint[]) AND source = 'file'
         ON CONFLICT DO NOTHING`,
        [ids],
      );
      const rows = await q.query('DELETE FROM bank_tx WHERE id = ANY($1::bigint[]) RETURNING id', [ids]);
      await detectTransfers(q, m.householdId, true);
      return { changed: rows.length };
    });
  }

  /** Categories picked per transaction, e.g. accepted proposals or taking them back. */
  @Writes()
  async assign(m: Member, items: { id: number; categoryId: number | null }[]): Promise<{ changed: number }> {
    const scope = await this.access.scope(m);
    return this.db.tx(async (q) => {
      await this.writable(
        q,
        scope,
        items.map((i) => i.id),
        m.id,
      );
      const changed = await this.setCategories(q, m.householdId, items);
      await this.privacy.hideByRule(
        q,
        m.householdId,
        items.map((i) => i.id),
        m.id,
        true,
      );
      return { changed };
    });
  }

  /** Transactions the member may change that have no category, newest first, with a proposal from history. */
  async proposals(m: Member) {
    const scope = await this.access.scope(m);
    const open = await this.db.query<{
      id: number;
      date: string;
      amount: number;
      description: string;
      counterparty: string;
      account: string;
      currency: string;
      pln: number | null;
    }>(
      `SELECT t.id, t.date, t.amount, t.description, t.counterparty, a.name AS account, a.currency, pln(t) AS pln
       FROM ${seenTx('$2')} t JOIN bank_accounts a ON a.id = t.account_id
       WHERE t.account_id = ANY($1::bigint[]) AND t.category_id IS NULL AND NOT t.transfer AND ${UNSPLIT}
         AND NOT ${personalRow('t')}
       ORDER BY t.date DESC, t.id DESC`,
      [scope.ids('bank', 'write'), m.id],
    );
    const history = await this.db.query<{
      description: string;
      counterparty: string;
      categoryId: number;
      date: string;
    }>(
      `SELECT t.description, t.counterparty, t.category_id AS "categoryId", t.date FROM ${seenTx('$2')} t
       WHERE t.account_id = ANY($1::bigint[]) AND t.category_id IS NOT NULL AND NOT ${personalRow('t')}`,
      [scope.ids('bank'), m.id],
    );
    const names = new Map(
      (
        await this.db.query<{ id: number; name: string }>(
          'SELECT id, name FROM categories WHERE household_id = $1',
          [m.householdId],
        )
      ).map((c) => [c.id, c.name]),
    );
    return {
      count: open.length,
      amount: open.reduce((sum, t) => sum + (t.pln ?? 0), 0),
      items: open.slice(0, PROPOSALS).map((t) => {
        const categoryId = proposeCategory(t, history);
        return { ...t, categoryId, category: categoryId ? (names.get(categoryId) ?? null) : null };
      }),
    };
  }

  /** Tags used on transactions the member sees in full. */
  async tags(m: Member): Promise<string[]> {
    const scope = await this.access.scope(m);
    const rows = await this.db.query<{ tag: string }>(
      `SELECT DISTINCT unnest(tags) AS tag FROM bank_tx
       WHERE account_id = ANY($1::bigint[]) AND NOT ${hiddenFrom('id', '$2')} ORDER BY 1`,
      [scope.ids('bank'), m.id],
    );
    return rows.map((r) => r.tag);
  }

  /**
   * Category by hand, optionally as a rule for similar ones; a split into parts; marking an own transfer;
   * the note, the tags and "not a duplicate".
   */
  @Writes()
  async update(m: Member, id: number, patch: TransactionPatch, dryRun = false): Promise<{ changed: number }> {
    const scope = await this.access.scope(m);
    return this.db.tx(async (q) => {
      const [tx] = await q.query<{
        accountId: number;
        description: string;
        counterparty: string;
        amount: number;
      }>(
        `SELECT account_id AS "accountId", description, counterparty, amount FROM bank_tx
         WHERE id = $1 AND NOT ${hiddenFrom('id', '$2')} FOR UPDATE`,
        [id, m.id],
      );
      scope.needRow('bank', tx?.accountId, 'write', tr('bank.noTransaction'));
      if (patch.transfer !== undefined) {
        await q.query(
          `UPDATE bank_tx SET transfer = $2, transfer_by = 'user', transfer_account_id = NULL WHERE id = $1`,
          [id, patch.transfer],
        );
      }
      await q.query(
        `UPDATE bank_tx SET note = coalesce($2, note), tags = coalesce($3, tags),
           not_duplicate = coalesce($4, not_duplicate) WHERE id = $1`,
        [id, patch.note ?? null, patch.tags ? cleanTags(patch.tags) : null, patch.notDuplicate ?? null],
      );
      if (patch.split !== undefined) {
        await this.split(q, m.householdId, id, tx!.amount, patch.split);
        await this.privacy.hideByRule(q, m.householdId, [id], m.id, true);
        return { changed: 0 };
      }
      if (patch.categoryId === undefined) return { changed: 0 };
      await q.query('DELETE FROM bank_tx_splits WHERE tx_id = $1', [id]);
      if (patch.categoryId !== null) await this.ownCategory(q, m.householdId, patch.categoryId);
      const rule = patch.rule === undefined ? '' : normalizeText(patch.rule);
      if (patch.rule !== undefined) {
        if (!rule) throw new BadRequestException(problem('bank.giveRuleWord'));
        if (patch.categoryId === null) throw new BadRequestException(problem('bank.pickRuleCategory'));
        await q.query(
          // A word others already know stays known; one made only from hidden purchases stays hidden.
          `INSERT INTO category_rules AS r (household_id, pattern, category_id, tx_ids) VALUES ($1, $2, $3, ARRAY[$4::bigint])
           ON CONFLICT (household_id, pattern) DO UPDATE SET category_id = excluded.category_id, created_at = now(),
             gone_from = CASE WHEN origin_hidden(excluded.tx_ids, '{}') THEN r.gone_from ELSE '{}' END,
             tx_ids = CASE WHEN NOT origin_hidden(excluded.tx_ids, '{}') THEN excluded.tx_ids
                           WHEN NOT origin_hidden(r.tx_ids, r.gone_from) THEN r.tx_ids
                           ELSE r.tx_ids || excluded.tx_ids END`,
          [m.householdId, rule, patch.categoryId, id],
        );
      }
      const matches =
        rule && categorize(tx!.description, tx!.counterparty, [{ id: 0, pattern: rule, categoryId: 1 }]);
      await q.query(`UPDATE bank_tx SET category_id = $2, category_by = $3 WHERE id = $1`, [
        id,
        patch.categoryId,
        matches ? 'rule' : patch.categoryId === null ? null : 'user',
      ]);
      const changed = rule
        ? await this.recategorize(q, m.householdId, undefined, {
            accounts: scope.whole.ids('bank'),
            viewer: m.id,
          })
        : 0;
      if (patch.categoryId !== null) await this.privacy.hideByRule(q, m.householdId, [id], m.id, true);
      return { changed };
    }, dryRun);
  }

  /** Parts in different categories instead of one category; `null` takes the split back. */
  private async split(
    q: Queryable,
    householdId: number,
    id: number,
    amount: number,
    parts: SplitPart[] | null,
  ) {
    await q.query('DELETE FROM bank_tx_splits WHERE tx_id = $1', [id]);
    if (!parts) {
      await q.query('UPDATE bank_tx SET category_by = NULL WHERE id = $1 AND category_id IS NULL', [id]);
      await this.recategorize(q, householdId, [id]);
      return;
    }
    const error = splitError(amount, parts);
    if (error) throw new BadRequestException(error);
    for (const c of new Set(parts.map((p) => p.categoryId))) await this.ownCategory(q, householdId, c);
    await q.query(
      `INSERT INTO bank_tx_splits (tx_id, category_id, amount)
       SELECT $1, c, a FROM unnest($2::bigint[], $3::numeric[]) WITH ORDINALITY AS x(c, a, n) ORDER BY n`,
      [id, parts.map((p) => p.categoryId), parts.map((p) => p.amount)],
    );
    await q.query(`UPDATE bank_tx SET category_id = NULL, category_by = 'user' WHERE id = $1`, [id]);
  }

  private async writable(q: Queryable, scope: Scope, ids: number[], viewer: number) {
    const rows = await q.query<{ id: number; accountId: number }>(
      `SELECT id, account_id AS "accountId" FROM bank_tx
       WHERE id = ANY($1::bigint[]) AND NOT ${hiddenFrom('id', '$2')} FOR UPDATE`,
      [ids, viewer],
    );
    const accounts = new Map(rows.map((r) => [r.id, r.accountId]));
    for (const id of ids) scope.needRow('bank', accounts.get(id), 'write', tr('bank.noTransaction'));
  }

  private async setCategories(
    q: Queryable,
    householdId: number,
    items: { id: number; categoryId: number | null }[],
  ) {
    for (const c of new Set(items.map((i) => i.categoryId)))
      if (c !== null) await this.ownCategory(q, householdId, c);
    const ids = items.map((i) => i.id);
    await q.query('DELETE FROM bank_tx_splits WHERE tx_id = ANY($1::bigint[])', [ids]);
    const rows = await q.query(
      `UPDATE bank_tx t SET category_id = x.c, category_by = CASE WHEN x.c IS NULL THEN NULL ELSE 'user' END
       FROM unnest($1::bigint[], $2::bigint[]) AS x(id, c) WHERE t.id = x.id RETURNING t.id`,
      [ids, items.map((i) => i.categoryId)],
    );
    return rows.length;
  }

  private scopeOf(m: Member | Scope): Promise<Scope> | Scope {
    return 'member' in m ? m : this.access.scope(m);
  }

  private read(file: Upload, mapping?: ColumnMapping): Statement[] | null {
    try {
      return parseStatements(file.data, mapping);
    } catch (e) {
      if (e instanceof StatementFormatError) {
        if (e.unknownLayout && !mapping) return null;
        throw new BadRequestException(e.message);
      }
      throw new BadRequestException(problem('bank.unreadable'));
    }
  }

  /**
   * The account a file belongs to: the one picked, else the one with the file's number (a covered one fits the only
   * number with its ends), else (no number in the file) the one of the member's accounts that already holds most of
   * its rows, or that was made from a file which named the account the same.
   */
  private async matchAccount(
    q: Queryable,
    scope: Scope,
    s: Statement,
    rows: { fingerprint: string }[],
    accountId?: number,
    guess = true,
  ): Promise<Account | undefined> {
    const cols = `id, name, number, balance_date AS "balanceDate"`;
    if (accountId) {
      scope.need('bank', accountId, 'upload');
      const [a] = await q.query<Account>(`SELECT ${cols} FROM bank_accounts WHERE id = $1`, [accountId]);
      return a;
    }
    if (s.account) {
      const all = await q.query<Account>(
        `SELECT ${cols} FROM bank_accounts WHERE household_id = $1 AND number <> '' ORDER BY id`,
        [scope.householdId],
      );
      const exact = all.filter((f) => f.number === s.account);
      const similar = all.filter((f) => sameAccount(f.number, s.account!));
      const found = exact.length ? exact : similar.length === 1 ? similar : [];
      const a =
        found.find((f) => scope.likely('bank', f.id)) ??
        found.find((f) => scope.allows('bank', f.id, 'upload'));
      if (a) return a;
      // An account hidden from the member answers like a number the household does not know.
      if (found.some((f) => scope.level('bank', f.id) !== 'hidden')) throw new ForbiddenException(NOT_YOURS);
      return undefined;
    }
    if (!guess) return undefined;
    const likely = scope.ids('bank', 'upload').filter((id) => scope.likely('bank', id));
    const [a] = await q.query<Account>(
      `SELECT ${cols} FROM bank_accounts a WHERE a.id = (
         SELECT t.account_id FROM bank_tx t WHERE t.account_id = ANY($1::bigint[]) AND t.source = 'file'
           AND t.fingerprint = ANY($2::text[])
         GROUP BY t.account_id ORDER BY count(*) DESC, t.account_id LIMIT 1)`,
      [likely, rows.map((r) => r.fingerprint)],
    );
    if (a || !s.label) return a;
    const [named] = await q.query<Account>(
      `SELECT ${cols} FROM bank_accounts
       WHERE id = ANY($1::bigint[]) AND bank = $2 AND name = $3 AND currency = $4 AND number = '' ORDER BY id LIMIT 1`,
      [likely, s.bankName, accountName(s), s.currency],
    );
    return named;
  }

  private numberMismatch(account: Account | undefined, s: Statement): string[] {
    if (!account?.number || !s.account || sameAccount(account.number, s.account)) return [];
    return [tr('bank.wrongAccount', { account: s.account.slice(-4), number: account.number.slice(-4) })];
  }

  private async resolveAccount(
    q: Queryable,
    scope: Scope,
    s: Statement,
    rows: { fingerprint: string }[],
    target: Target,
  ): Promise<Account> {
    const cols = `id, name, number, balance_date AS "balanceDate"`;
    const a = await this.matchAccount(q, scope, s, rows, target.accountId, !target.accountName);
    // A number the account did not have, or had with its middle covered.
    const better = !a?.number ? !!target.accountId : a.number.includes('*') && !s.account?.includes('*');
    if (a && better && s.account) {
      await q.query(
        `UPDATE bank_accounts a SET number = $2, bank = $3 WHERE id = $1
         AND NOT EXISTS (SELECT 1 FROM bank_accounts o WHERE o.household_id = a.household_id
                           AND o.user_id IS NOT DISTINCT FROM a.user_id AND o.number = $2)`,
        [a.id, s.account, s.bankName],
      );
    }
    if (a) return a;
    const name = target.accountName || accountName(s);
    const [created] = await q.query<Account>(
      `INSERT INTO bank_accounts (household_id, user_id, name, bank, number, currency)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${cols}`,
      [scope.householdId, scope.member.id, name.slice(0, 60), s.bankName, s.account ?? '', s.currency],
    );
    return created;
  }

  /** The first cash account the member may change; a new own one when there is none. */
  private async cashAccount(q: Queryable, scope: Scope): Promise<number> {
    const [a] = await q.query<{ id: number }>(
      'SELECT id FROM bank_accounts WHERE id = ANY($1::bigint[]) AND cash ORDER BY id LIMIT 1',
      [scope.ids('bank', 'write').filter((id) => scope.likely('bank', id))],
    );
    if (a) return a.id;
    const [created] = await q.query<{ id: number }>(
      `INSERT INTO bank_accounts (household_id, user_id, name, cash) VALUES ($1, $2, $3, true) RETURNING id`,
      [scope.householdId, scope.member.id, tr('bank.cashAccount')],
    );
    return created.id;
  }

  private async ownCategory(q: Queryable, householdId: number, id: number) {
    const [c] = await q.query('SELECT 1 FROM categories WHERE id = $1 AND household_id = $2', [
      id,
      householdId,
    ]);
    if (!c) throw new NotFoundException(problem('common.noCategory'));
  }

  /** Once per household, the first time it works with bank data: default categories and rules. */
  private async setup(q: Queryable, householdId: number) {
    const [first] = await q.query(
      'UPDATE households SET bank_ready = true WHERE id = $1 AND NOT bank_ready RETURNING id',
      [householdId],
    );
    if (!first) return;
    await q.query(
      `INSERT INTO categories (household_id, name) SELECT $1, n FROM unnest($2::text[]) AS n ON CONFLICT DO NOTHING`,
      [householdId, DEFAULT_CATEGORIES],
    );
    const categories = await q.query<{ id: number; name: string }>(
      'SELECT id, name FROM categories WHERE household_id = $1 AND name = ANY($2::text[])',
      [householdId, DEFAULT_CATEGORIES],
    );
    const ids = new Map(categories.map((c) => [c.name, c.id]));
    await q.query(
      `INSERT INTO category_rules (household_id, pattern, category_id)
       SELECT $1, p, c FROM unnest($2::text[], $3::bigint[]) AS x(p, c) ON CONFLICT DO NOTHING`,
      [householdId, DEFAULT_RULES.map((r) => r[0]), DEFAULT_RULES.map((r) => ids.get(r[1]))],
    );
  }

  private loadRules(q: Queryable, householdId: number) {
    return q.query<Rule>(
      'SELECT id, pattern, category_id AS "categoryId" FROM category_rules WHERE household_id = $1',
      [householdId],
    );
  }

  /**
   * Applies the household's rules to every transaction not categorized by hand (or only to `ids`).
   * Returns how many changed, counting only what `seen.viewer` sees on accounts `seen.accounts` when given.
   */
  private async recategorize(
    q: Queryable,
    householdId: number,
    ids?: number[],
    seen?: { accounts: number[]; viewer: number },
  ) {
    if (ids && !ids.length) return 0;
    const rules = await this.loadRules(q, householdId);
    const rows = await q.query<{
      id: number;
      accountId: number;
      description: string;
      counterparty: string;
      categoryId: number | null;
      hidden: boolean;
    }>(
      `SELECT t.id, t.account_id AS "accountId", t.description, t.counterparty, t.category_id AS "categoryId",
              ${hiddenFrom('t.id', '$3')} AS hidden
       FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id
       WHERE a.household_id = $1 AND t.category_by IS DISTINCT FROM 'user' AND ($2::bigint[] IS NULL OR t.id = ANY($2))`,
      [householdId, ids ?? null, seen?.viewer ?? null],
    );
    const changes = rows
      .map((r) => ({
        id: r.id,
        accountId: r.accountId,
        hidden: r.hidden,
        before: r.categoryId,
        after: categorize(r.description, r.counterparty, rules),
      }))
      .filter((r) => r.before !== r.after);
    if (changes.length) {
      await q.query(
        `UPDATE bank_tx t SET category_id = x.c, category_by = CASE WHEN x.c IS NULL THEN NULL ELSE 'rule' END
         FROM unnest($1::bigint[], $2::bigint[]) AS x(id, c) WHERE t.id = x.id`,
        [changes.map((c) => c.id), changes.map((c) => c.after)],
      );
    }
    return seen
      ? changes.filter((c) => !c.hidden && seen.accounts.includes(c.accountId)).length
      : changes.length;
  }
}

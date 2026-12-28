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
  countedTx,
  hiddenFrom,
  inPln,
  Imports,
  ruleHidden,
  seesCategory,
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
import { addDays, monthRange, thisMonth, today } from '../common/dates.js';
import { round2 } from '../common/money.js';
import { balancesAfter, dailyBalances, type DayTotal, dayTotals, type Known, type Move } from './balance.js';
import { accountRemoval, removeKept, restoreKept } from '../common/removal.js';
import { Db, type Queryable } from '../db/db.service.js';
import { PriceSync } from '../prices/price-sync.service.js';
import { z } from 'zod';
import {
  cleanTags,
  normalizeText,
  categoryProposer,
  ruleFinder,
  searchable,
  splitError,
  type SplitPart,
  suggestPattern,
  withOccurrence,
} from './engine.js';
import { type Held, matchRows } from './match.js';
import { type ColumnMapping, sameAccount, type Statement } from './parsers/index.js';
import { adoptAccounts } from '../loans/adopt.js';
import { CategoriesService } from './categories.service.js';
import { PrivacyService } from './privacy.service.js';
import { chooseTransfer, detectTransfers, endTransfers } from './transfers.js';
import { readSent } from '../reading/reader.js';
import { problem, tr } from '../i18n/texts.js';

const UNSPLIT = 'NOT EXISTS (SELECT 1 FROM bank_tx_splits s WHERE s.tx_id = t.id)';
export const TAG_LENGTH = 30;

/** Who a transaction is hidden from and until when, for the people who still see it; null when it is not hidden. */
const PRIVACY = `(SELECT json_build_object('by', min(b.name), 'byId', min(h.hidden_by), 'until', min(h.until),
    'from', json_agg(json_build_object('id', u.id, 'name', u.name) ORDER BY u.name))
  FROM tx_hidden h JOIN users u ON u.id = h.user_id JOIN users b ON b.id = h.hidden_by
  WHERE h.tx_id = t.id AND (h.until IS NULL OR h.until > current_date) HAVING count(*) > 0)`;

/** A row of `TRANSACTIONS`, as the database gives it. */
export interface TransactionRow {
  id: number;
  date: string;
  amount: number;
  description: string;
  counterparty: string;
  source: 'file' | 'manual' | 'personal';
  transfer: boolean;
  transferBy: string | null;
  transferAccountId: number | null;
  transferAccount: string | null;
  categoryId: number | null;
  category: string | null;
  look: CategoryLook | null;
  categoryBy: 'rule' | 'user' | 'learned' | 'company' | 'bank' | null;
  accountId: number;
  account: string;
  currency: string;
  pln: number | null;
  note: string;
  tags: string[];
  splits: { categoryId: number; category: string; amount: number; look: CategoryLook | null }[];
  duplicate: { id: number; description: string; file: string | null; source: 'file' | 'manual' } | null;
  personal: boolean;
  privacy: { by: string; byId: number; until: string | null; from: { id: number; name: string }[] } | null;
}

const KIND = `CASE WHEN t.transfer THEN 'transfer' WHEN t.amount < 0 THEN 'expense' ELSE 'income' END`;
/** The colour (a place on the list of eight) and the icon of the envelope a category is in. */
export interface CategoryLook {
  color: number;
  icon: string;
}
/** The envelope of a category gives it its colour and icon. */
const LOOK = (category: string) =>
  `(SELECT json_build_object('color', e.color, 'icon', e.icon) FROM envelope_categories ec
    JOIN envelopes e ON e.id = ec.envelope_id WHERE ec.category_id = ${category})`;

export const TRANSACTIONS: ListSpec = {
  select: `t.id, t.date, t.amount, t.description, t.counterparty, t.source, t.transfer,
           t.transfer_by AS "transferBy", t.transfer_account_id AS "transferAccountId", ta.name AS "transferAccount",
           t.category_id AS "categoryId", c.name AS category, ${LOOK('t.category_id')} AS look,
           t.category_by AS "categoryBy", t.account_id AS "accountId", a.name AS account, a.currency,
           pln(t) AS pln, t.note, t.tags,
           (SELECT coalesce(json_agg(json_build_object('categoryId', s.category_id, 'category', sc.name,
                   'amount', s.amount, 'look', ${LOOK('s.category_id')}) ORDER BY s.id), '[]')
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
     JOIN bank_accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN bank_accounts ta ON ta.id = t.transfer_account_id`,
  scope: (s) => s.accounts('bank', 't.account_id'),
  key: 't.id',
  sort: {
    date: 't.date',
    amount: 'coalesce(pln(t), t.amount)',
    pln: 'pln(t)',
    name: "lower(coalesce(nullif(t.counterparty, ''), t.description))",
    account: 'lower(a.name)',
    // Transfers after categories, by the account on the other side; one to an account outside the app first.
    category: "CASE WHEN t.transfer THEN '~' || lower(coalesce(ta.name, '')) ELSE lower(c.name) END",
  },
  defaultSort: '-date',
  search: ['t.description', 't.counterparty', 'c.name', 't.note', "array_to_string(t.tags, ' ')", 'ta.name'],
  // One transfer between two listed accounts is one row, the outgoing one; a list of one account shows its side.
  twin: { of: 'CASE WHEN t.transfer AND t.amount > 0 THEN t.transfer_tx_id END', unless: 'account' },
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

/** `pln(t)` without asking for a rate for every transaction in zloty. */
const PLN = `CASE WHEN a.currency = 'PLN' THEN t.amount ELSE pln(t) END`;
const COUNTED = `NOT t.transfer AND NOT ${maybeDuplicate('t.id', 'viewer.id')}`;
const TOTALS = `coalesce(sum(-${PLN}) FILTER (WHERE ${COUNTED} AND t.amount < 0), 0) AS expenses,
  coalesce(sum(${PLN}) FILTER (WHERE ${COUNTED} AND t.amount > 0), 0) AS income,
  count(*) AS count, count(*) FILTER (WHERE t.transfer) AS transfers,
  count(*) FILTER (WHERE a.currency <> 'PLN') AS "foreign",
  count(*) FILTER (WHERE ${COUNTED} AND ${PLN} IS NULL) AS "noRate",
  count(*) FILTER (WHERE NOT t.transfer AND ${maybeDuplicate('t.id', 'viewer.id')}) AS duplicates,
  coalesce(sum(t.amount), 0) AS net`;

const PREVIEW_ROWS = 100;
const PROPOSALS = 20;

/** An own account on the other side of a transfer, or null for an account outside the app. */
export interface TransferTo {
  accountId: number | null;
}
export type BulkAction =
  { categoryId: number | null } | { tag: string } | { transfer: TransferTo } | { remove: true };
export interface TransactionPatch {
  categoryId?: number | null;
  rule?: string;
  /** Only this one: the choice teaches nothing about the next purchases. */
  once?: boolean;
  transfer?: TransferTo;
  note?: string;
  tags?: string[];
  split?: SplitPart[] | null;
  notDuplicate?: boolean;
}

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
  /** The balance in zloty at today's rate; null without a balance or a rate. */
  pln: number | null;
  /** Null when only the balance may be seen. */
  count: number | null;
  /** This month in zloty, without own transfers; null when only the balance may be seen. */
  income: number | null;
  expenses: number | null;
  /** Own transfers of this month, in the currency of the account. */
  transfers: number | null;
  /** Possible duplicates of this month not decided yet, left out of its income and spending; null as above. */
  duplicates: number | null;
  level: Exclude<Level, 'hidden'>;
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

/** The head of a statement without rows, for an account a bank connection names. */
const EMPTY: Statement = {
  bank: 'bank',
  bankName: '',
  format: 'bank',
  account: null,
  label: '',
  currency: 'PLN',
  rows: [],
  closingBalance: null,
  warnings: [],
};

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
    private readonly categorizing: CategoriesService,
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
    const page = await this.lists.page<TransactionRow>(TRANSACTIONS, scope, query);
    const after = await this.balancesAfter(scope, query);
    return {
      ...page,
      items: page.items.map((t) => ({
        ...t,
        after: after?.get(t.id) ?? null,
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
      net: number;
    }>(TRANSACTIONS, m, query, TOTALS);
  }

  /** Expenses and income per month (`YYYY-MM`) over everything the same query would list. */
  monthly(m: Member | Scope, query: ListQuery) {
    return this.lists.groups<{ month: string; expenses: number; income: number; count: number }>(
      TRANSACTIONS,
      m,
      query,
      `to_char(t.date, 'YYYY-MM') AS month,
       coalesce(sum(-${PLN}) FILTER (WHERE ${COUNTED} AND t.amount < 0), 0) AS expenses,
       coalesce(sum(${PLN}) FILTER (WHERE ${COUNTED} AND t.amount > 0), 0) AS income,
       count(*) FILTER (WHERE NOT ${maybeDuplicate('t.id', 'viewer.id')}) AS count`,
      `to_char(t.date, 'YYYY-MM')`,
    );
  }

  /**
   * Accounts seen at least by their balance, with the balance in zloty at today's rate. The number of transactions,
   * and income and spending of this month in zloty, only with the whole account.
   */
  async accounts(m: Member | Scope, only?: number): Promise<BankAccountView[]> {
    const scope = await this.scopeOf(m);
    const ids = only === undefined ? scope.ids('bank', 'balance') : [only];
    const month = monthRange(thisMonth());
    const rows = await this.db.query<
      Omit<BankAccountView, 'level' | 'canChange' | 'canUpload' | 'business' | 'pln'>
    >(
      `SELECT a.id, a.name, a.bank, a.number, a.currency, a.cash,
              a.balance_date AS "balanceDate", a.balance_source AS "balanceSource",
              CASE WHEN a.balance IS NULL THEN NULL ELSE a.balance + coalesce(
                (SELECT sum(t.amount) FROM bank_tx t WHERE t.account_id = a.id AND t.date > a.balance_date), 0)
              END AS balance,
              (SELECT count(*) FROM ${seenTx('$2')} t WHERE t.account_id = a.id) AS count,
              fx_rate(a.currency, current_date) AS rate,
              m.income, m.expenses, m.transfers,
              (SELECT count(*) FROM ${seenTx('$2')} t
               WHERE t.account_id = a.id AND NOT t.transfer AND t.date BETWEEN $4::date AND $5::date
                 AND ${maybeDuplicate('t.id', '$2')}) AS duplicates
       FROM bank_accounts a LEFT JOIN (
         SELECT t.account_id,
                coalesce(sum(${inPln('t', '$2')}) FILTER (WHERE NOT t.transfer AND t.amount > 0), 0) AS income,
                coalesce(sum(-${inPln('t', '$2')}) FILTER (WHERE NOT t.transfer AND t.amount < 0), 0) AS expenses,
                coalesce(sum(t.amount) FILTER (WHERE t.transfer), 0) AS transfers
         FROM ${countedTx('$2')} t
         WHERE t.account_id = ANY($3::bigint[]) AND t.date BETWEEN $4::date AND $5::date
         GROUP BY t.account_id
       ) m ON m.account_id = a.id
       WHERE a.id = ANY($1::bigint[]) ORDER BY a.cash, a.name, a.id`,
      [ids, scope.member.id, ids.filter((id) => scope.allows('bank', id, 'full')), month.from, month.to],
    );
    return rows.flatMap((a) => {
      const level = scope.level('bank', a.id);
      if (level === 'hidden') return [];
      const whole = level === 'full';
      return {
        ...a,
        pln:
          a.balance === null
            ? null
            : a.currency === 'PLN'
              ? a.balance
              : a.rate === null
                ? null
                : round2(a.balance * a.rate),
        count: whole ? a.count : null,
        income: whole ? (a.income ?? 0) : null,
        expenses: whole ? (a.expenses ?? 0) : null,
        transfers: whole ? (a.transfers ?? 0) : null,
        duplicates: whole ? a.duplicates : null,
        level,
        canChange: scope.allows('bank', a.id, 'write'),
        canUpload: scope.allows('bank', a.id, 'upload'),
        business: scope.isBusiness(a.id),
      };
    });
  }

  /**
   * One account with its balance at the end of every day since its first transaction. The balance after each
   * transaction comes from today's one, over the rows the person sees: purchases hidden from them stand as the one
   * sum of their month on its first day, so no day gives away one of them. Only the balance without the whole account.
   */
  async account(
    m: Member,
    id: number,
  ): Promise<
    BankAccountView & { chart: { dates: string[]; values: number[] } | null; days: DayTotal[] | null }
  > {
    const scope = await this.access.scope(m);
    scope.seen('bank', id);
    const [a] = await this.accounts(scope, id);
    if (!a) throw new NotFoundException(problem('common.noAccount'));
    if (a.level !== 'full') return { ...a, chart: null, days: null };
    const moves = await this.moves(scope, id);
    // For the form of the balance, which counts the starting one as the person types.
    const days = a.canChange ? dayTotals(moves) : null;
    if (a.balance === null) return { ...a, chart: null, days };
    const known = this.endOf(a.balance, moves);
    const from = moves.length ? addDays(moves[0]!.date, -1) : known.date;
    const to = known.date;
    const values = dailyBalances(known, moves, from, to);
    const dates = values.map((_, i) => addDays(from, i));
    return { ...a, chart: { dates, values }, days };
  }

  /** The rows of one account as the person sees them, oldest first. */
  private moves(scope: Scope, id: number): Promise<Move[]> {
    return this.db.query<Move>(
      `SELECT t.id, t.date, t.amount FROM ${seenTx('$2')} t WHERE t.account_id = $1 ORDER BY t.date, t.id`,
      [id, scope.member.id],
    );
  }

  /** "Saldo po" of a list of one account with a known balance, in the order of days; null otherwise. */
  private async balancesAfter(scope: Scope, query: ListQuery): Promise<Map<number, number> | null> {
    const id = query.filters['account'];
    if (typeof id !== 'number' || !/^-?date$/.test(query.sort) || !scope.allows('bank', id, 'full'))
      return null;
    const [a] = await this.accounts(scope, id);
    if (a?.balance == null) return null;
    const moves = await this.moves(scope, id);
    return balancesAfter(this.endOf(a.balance, moves), moves);
  }

  /** Today's balance stands after the last transaction, also one dated later. */
  private endOf(balance: number, moves: Move[]): Known {
    const last = moves.at(-1)?.date ?? '';
    return { amount: balance, date: last > today() ? last : today() };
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
    await this.db.tx((q) => this.categorizing.setup(q, m.householdId));
    return this.db.query<{ id: number; name: string; look: CategoryLook | null }>(
      `SELECT c.id, c.name, ${LOOK('c.id')} AS look FROM categories c
       WHERE c.household_id = $1 AND ${seesCategory('c.id', '$2')} ORDER BY c.name`,
      [m.householdId, m.id],
    );
  }

  @Writes()
  async createCategory(m: Member, name: string) {
    await this.db.tx((q) => this.categorizing.setup(q, m.householdId));
    // One that only somebody else knows of becomes common, so nobody learns that it was there.
    const row = await this.db.one(
      `INSERT INTO categories AS c (household_id, name) VALUES ($1, $2)
       ON CONFLICT (household_id, name) DO UPDATE SET user_id = NULL WHERE NOT ${seesCategory('c.id', '$3')}
       RETURNING id, name`,
      [m.householdId, name, m.id],
    );
    if (!row) throw new BadRequestException(problem('bank.categoryExists'));
    return row;
  }

  rules(m: Member) {
    return this.db.query<{ id: number; pattern: string; categoryId: number; category: string }>(
      `SELECT r.id, r.pattern, r.category_id AS "categoryId", c.name AS category FROM category_rules r
       JOIN categories c ON c.id = r.category_id WHERE r.household_id = $1 AND NOT ${ruleHidden('r', '$2')} ORDER BY r.pattern`,
      [m.householdId, m.id],
    );
  }

  @Writes()
  async removeRule(m: Member, id: number): Promise<void> {
    await this.db.tx(async (q) => {
      const [row] = await q.query(
        `DELETE FROM category_rules r WHERE id = $1 AND household_id = $2
           AND NOT ${ruleHidden('r', '$3')} RETURNING id`,
        [id, m.householdId, m.id],
      );
      if (!row) throw new NotFoundException(problem('bank.noRule'));
      await this.categorizing.apply(q, m.householdId);
    });
  }

  /** What a file would bring, without saving it. `needsMapping` when the layout is unknown. */
  async preview(
    m: Member,
    file: Upload,
    o: { mapping?: ColumnMapping; accountId?: number; part?: number } = {},
  ) {
    const { mapping, accountId, part = 0 } = o;
    const read = await readSent('bank', file, { mapping, loans: true });
    // The history of a loan goes to a loan, so the page asks which one.
    if ('loan' in read) return { needsMapping: false as const, loan: read.loan };
    if ('grid' in read) {
      // Columns can be pointed at in a text file only.
      if (!read.grid) throw new BadRequestException(problem('bank.unknownWorkbook'));
      return { needsMapping: true as const, grid: read.grid };
    }
    const { statements } = read;
    const statement = partOf(statements, part);
    const scope = await this.access.scope(m);
    await this.db.tx((q) => this.categorizing.setup(q, m.householdId));
    const rows = withOccurrence(statement.rows);
    const account = await this.matchAccount(this.db, scope, statement, rows, accountId);
    const known = account
      ? matchRows(rows, await this.held(this.db, account.id, rows), false).map((r) => !!r.held)
      : rows.map(() => false);
    const choose = await this.categorizing.chooser(this.db, m.householdId, {
      accountId: account?.id ?? null,
      memberId: m.id,
      rows,
    });
    const categories = new Map(
      (
        await this.db.query<{ id: number; name: string; look: CategoryLook | null }>(
          `SELECT c.id, c.name, ${LOOK('c.id')} AS look FROM categories c WHERE c.household_id = $1`,
          [m.householdId],
        )
      ).map((c) => [c.id, c]),
    );
    const marked = rows.map((r, i) => {
      const c = categories.get(choose({ ...r, bank: statement.bankName })?.categoryId ?? 0);
      return {
        date: r.date,
        amount: r.amount,
        description: r.description,
        counterparty: r.counterparty,
        duplicate: known[i]!,
        category: c?.name ?? null,
        look: c?.look ?? null,
      };
    });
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
    const read = await readSent('bank', file, { mapping });
    if (!('statements' in read)) throw new BadRequestException(problem('bank.layoutUnknown'));
    return this.saveStatement(m, partOf(read.statements, target.part ?? 0), file.name, target);
  }

  /** The account a bank connection may fill: found by its number, or null when it is new to the person. */
  async accountOf(m: Member, number: string): Promise<number | null> {
    if (!number) return null;
    const scope = await this.access.scope(m);
    const head = { ...EMPTY, account: number };
    // One led by another person at home is not offered.
    const found = await this.matchAccount(this.db, scope, head, [], undefined, false).catch((e: unknown) => {
      if (e instanceof ForbiddenException) return undefined;
      throw e;
    });
    return found?.id ?? null;
  }

  /** Makes sure of the account transactions of a bank connection go to: the one picked, or a new one. */
  @Imports()
  async accountFor(
    m: Member,
    from: { number: string; currency: string; bankName: string },
    target: Target,
  ): Promise<number> {
    const scope = await this.access.scope(m);
    return this.db.tx(async (q) => {
      const head = { ...EMPTY, ...from, account: from.number || null };
      const account = await this.resolveAccount(q, scope, head, [], target);
      const [same] = await q.query('SELECT 1 FROM bank_accounts WHERE id = $1 AND currency = $2', [
        account.id,
        from.currency,
      ]);
      if (!same) throw new BadRequestException(problem('bank.otherCurrency'));
      return account.id;
    });
  }

  /**
   * Saves what the bank itself gave, on the same path as a file. A fetch that brought nothing new leaves no upload
   * behind, only the balance.
   */
  @Imports()
  async saveFetched(m: Member, statement: Statement, accountId: number) {
    return this.saveStatement(m, statement, statement.bankName, { accountId });
  }

  private async saveStatement(m: Member, statement: Statement, filename: string, target: Target) {
    const fromBank = statement.format === 'bank';
    const rows = withOccurrence(statement.rows);
    const scope = await this.access.scope(m);
    const result = await this.db.tx(async (q) => {
      await this.categorizing.setup(q, m.householdId);
      const account = await this.resolveAccount(q, scope, statement, rows, target);
      // Of two savings at once the second sees what the first has added.
      await q.query('SELECT 1 FROM bank_accounts WHERE id = $1 FOR UPDATE', [account.id]);
      const matched = matchRows(rows, await this.held(q, account.id, rows), fromBank);
      const fresh = rows.flatMap((r, i) => {
        const { held, occurrence, distinct } = matched[i]!;
        return held ? [] : [{ ...r, occurrence, distinct }];
      });
      if (fromBank) await this.nameHeld(q, rows, matched);
      const dateFrom = rows[0]?.date ?? null;
      const dateTo = rows.at(-1)?.date ?? null;
      const closing = statement.closingBalance;
      const warnings = [...statement.warnings, ...this.numberMismatch(account, statement)];
      const newer = closing && (!account.balanceDate || closing.date >= account.balanceDate);
      if (newer)
        await q.query(
          `UPDATE bank_accounts SET balance = $2, balance_date = $3, balance_source = 'file' WHERE id = $1`,
          [account.id, closing.amount, closing.date],
        );
      const done = { accountId: account.id, accountName: account.name, dateFrom, dateTo, warnings };
      if (fromBank && !fresh.length)
        return { ...done, id: null, unknown: false, rowsNew: 0, rowsDup: rows.length, transfers: 0 };
      const [imp] = await q.query<{ id: number }>(
        `INSERT INTO imports (household_id, user_id, bank_account_id, kind, filename, date_from, date_to,
                              closing_balance, closing_date)
         VALUES ($1, $2, $3, 'bank', $4, $5, $6, $7, $8) RETURNING id`,
        [
          m.householdId,
          m.id,
          account.id,
          filename.slice(0, 200),
          dateFrom,
          dateTo,
          closing?.amount ?? null,
          closing?.date ?? null,
        ],
      );
      const added = await q.query<{ id: number }>(
        `INSERT INTO bank_tx (account_id, import_id, source, fingerprint, occurrence, date, amount,
                              description, counterparty, counter_account, bank_category, synced, bank_ref, booked,
                              not_duplicate)
         SELECT $1, $2, 'file', x.fingerprint, x.occurrence, x.date, x.amount,
                x.description, x.counterparty, x."counterAccount", coalesce(x."bankCategory", ''), $4, x.ref, x.booked,
                x."distinct"
         FROM jsonb_to_recordset($3::jsonb) AS x(fingerprint text, occurrence int, date date, amount numeric,
                description text, counterparty text, "counterAccount" text, "bankCategory" text, ref text,
                booked date, "distinct" boolean)
         ON CONFLICT DO NOTHING RETURNING id`,
        [account.id, imp.id, JSON.stringify(fresh), fromBank],
      );
      await q.query('UPDATE imports SET rows_new = $2, rows_dup = $3, warnings = $4 WHERE id = $1', [
        imp.id,
        added.length,
        rows.length - added.length,
        JSON.stringify(warnings),
      ]);
      await this.categorizing.applyNew(
        q,
        m.householdId,
        added.map((a) => a.id),
        { accountId: account.id, memberId: m.id, rows: fresh },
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
      const [{ unknown }] = await q.query<{ unknown: boolean }>(
        'SELECT balance IS NULL AS unknown FROM bank_accounts WHERE id = $1',
        [account.id],
      );
      return {
        ...done,
        id: imp.id,
        unknown,
        rowsNew: added.length,
        rowsDup: rows.length - added.length,
        transfers,
      };
    });
    void this.sync.run();
    const { unknown, ...done } = result;
    // A new account is not in the scope taken before it was made.
    const mayGive = unknown && (await this.access.scope(m)).allows('bank', result.accountId, 'write');
    return { ...done, needsBalance: mayGive };
  }

  /** Rows of an account on the days of `rows`, also removed ones: a new file or fetch does not bring them back. */
  private held(q: Queryable, accountId: number, rows: { date: string; booked?: string | null }[]) {
    const days = rows.flatMap((r) => [r.date, r.booked ?? r.date]).sort();
    if (!days.length) return Promise.resolve([]);
    return q.query<Held>(
      `SELECT id, date, booked, amount, fingerprint, occurrence, bank_ref AS ref, synced, source = 'manual' AS manual
       FROM bank_tx WHERE account_id = $1 AND (date BETWEEN $2 AND $3 OR booked BETWEEN $2 AND $3)
       UNION ALL
       SELECT NULL, date, booked, coalesce(amount, 0), fingerprint, occurrence, bank_ref, synced, false
       FROM bank_tx_removed WHERE account_id = $1
         AND (date IS NULL OR date BETWEEN $2 AND $3 OR booked BETWEEN $2 AND $3)
       ORDER BY id`,
      [accountId, days[0], days.at(-1)],
    );
  }

  /** Rows of a file the bank has now given too get its number, so the next fetch knows them without guessing. */
  private async nameHeld(
    q: Queryable,
    rows: { ref?: string | null; booked?: string | null }[],
    matched: { held: Held | null }[],
  ) {
    const named = rows.flatMap((r, i) => {
      const id = matched[i]!.held?.id;
      return id && !matched[i]!.held!.synced ? [{ id, ref: r.ref ?? null, booked: r.booked ?? null }] : [];
    });
    if (named.length)
      await q.query(
        `UPDATE bank_tx t SET synced = true, bank_ref = x.ref, booked = x.booked
         FROM jsonb_to_recordset($1::jsonb) AS x(id bigint, ref text, booked date) WHERE t.id = x.id`,
        [JSON.stringify(named)],
      );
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
      await this.categorizing.setup(q, m.householdId);
      const accountId = item.accountId ?? (await this.cashAccount(q, scope));
      if (item.categoryId) await this.ownCategory(q, m, item.categoryId);
      const [row] = await q.query<{ id: number }>(
        `INSERT INTO bank_tx (account_id, source, fingerprint, date, amount, description, category_id, category_by, chosen_at)
         VALUES ($1, 'manual', $2, $3, $4, $5, $6, CASE WHEN $6::bigint IS NULL THEN NULL ELSE 'user' END,
                 CASE WHEN $6::bigint IS NULL THEN NULL ELSE now() END)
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
      if (!item.categoryId)
        await this.categorizing.applyNew(q, m.householdId, [row.id], {
          accountId,
          memberId: m.id,
          rows: [{ description: item.description, counterparty: '' }],
        });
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
        await endTransfers(q, ids, scope.ids('bank', 'write'));
        const changed = await this.setCategories(
          q,
          m,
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
        await this.transferTo(q, scope, ids, action.transfer.accountId, m.id);
        return { changed: ids.length };
      }
      await q.query(
        `INSERT INTO bank_tx_removed (account_id, fingerprint, occurrence, synced, bank_ref, booked, date, amount)
         SELECT account_id, fingerprint, occurrence, synced, bank_ref, booked, date, amount FROM bank_tx WHERE id = ANY($1::bigint[]) AND source = 'file'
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
      const changed = await this.setCategories(q, m, items);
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
    const propose = categoryProposer(history);
    return {
      count: open.length,
      amount: open.reduce((sum, t) => sum + (t.pln ?? 0), 0),
      items: open.slice(0, PROPOSALS).map((t) => {
        const categoryId = propose(t);
        return { ...t, categoryId, category: categoryId ? (names.get(categoryId) ?? null) : null };
      }),
    };
  }

  /** Tags used on transactions the member sees in full. */
  async tags(m: Member): Promise<string[]> {
    const scope = await this.access.scope(m);
    const rows = await this.db.query<{ tag: string }>(
      `SELECT DISTINCT unnest(tags) AS tag FROM bank_tx
       WHERE account_id = ANY($1::bigint[]) AND tags <> '{}' AND NOT ${hiddenFrom('id', '$2')} ORDER BY 1`,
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
      scope.needRow('bank', tx?.accountId, 'write', 'bank.noTransaction');
      if (patch.transfer) await this.transferTo(q, scope, [id], patch.transfer.accountId, m.id);
      // A category in place of the account ends the transfer, on both sides.
      else if (patch.categoryId !== undefined || patch.split !== undefined)
        await endTransfers(q, [id], scope.ids('bank', 'write'));
      await q.query(
        `UPDATE bank_tx SET note = coalesce($2, note), tags = coalesce($3, tags),
           not_duplicate = coalesce($4, not_duplicate) WHERE id = $1`,
        [id, patch.note ?? null, patch.tags ? cleanTags(patch.tags) : null, patch.notDuplicate ?? null],
      );
      if (patch.split !== undefined) {
        await this.split(q, m, id, tx!.amount, patch.split);
        await this.privacy.hideByRule(q, m.householdId, [id], m.id, true);
        return { changed: 0 };
      }
      if (patch.categoryId === undefined) return { changed: 0 };
      await q.query('DELETE FROM bank_tx_splits WHERE tx_id = $1', [id]);
      if (patch.categoryId !== null) await this.ownCategory(q, m, patch.categoryId);
      const rule = patch.rule === undefined ? '' : normalizeText(patch.rule);
      if (patch.rule !== undefined) {
        if (!rule) throw new BadRequestException(problem('bank.giveRuleWord'));
        if (patch.categoryId === null) throw new BadRequestException(problem('bank.pickRuleCategory'));
        await q.query(
          // It keeps every purchase it was made from, because each lets in whoever sees it; a rule of the app is common.
          `INSERT INTO category_rules AS r (household_id, pattern, category_id, tx_ids) VALUES ($1, $2, $3, ARRAY[$4::bigint])
           ON CONFLICT (household_id, pattern) DO UPDATE SET category_id = excluded.category_id, created_at = now(),
             tx_ids = CASE WHEN r.tx_ids = '{}' OR r.tx_ids @> excluded.tx_ids THEN r.tx_ids
                           ELSE r.tx_ids || excluded.tx_ids END`,
          [m.householdId, rule, patch.categoryId, id],
        );
      }
      const matches =
        rule &&
        ruleFinder([{ id: 0, pattern: rule, categoryId: 1 }])(searchable(tx!.description, tx!.counterparty));
      await q.query(
        `UPDATE bank_tx SET category_id = $2, category_by = $3, chosen_at = CASE WHEN $3 = 'user' AND NOT $4 THEN now() END WHERE id = $1`,
        [
          id,
          patch.categoryId,
          matches ? 'rule' : patch.categoryId === null ? null : 'user',
          patch.once ?? false,
        ],
      );
      const changed = rule
        ? await this.categorizing.apply(q, m.householdId, undefined, {
            accounts: scope.whole.ids('bank'),
            viewer: m.id,
          })
        : 0;
      if (patch.categoryId !== null) await this.privacy.hideByRule(q, m.householdId, [id], m.id, true);
      return { changed };
    }, dryRun);
  }

  /** Parts in different categories instead of one category; `null` takes the split back. */
  private async split(q: Queryable, m: Member, id: number, amount: number, parts: SplitPart[] | null) {
    await q.query('DELETE FROM bank_tx_splits WHERE tx_id = $1', [id]);
    if (!parts) {
      await q.query('UPDATE bank_tx SET category_by = NULL WHERE id = $1 AND category_id IS NULL', [id]);
      await this.categorizing.apply(q, m.householdId, [id]);
      return;
    }
    const error = splitError(amount, parts);
    if (error) throw new BadRequestException(error);
    for (const c of new Set(parts.map((p) => p.categoryId))) await this.ownCategory(q, m, c);
    await q.query(
      `INSERT INTO bank_tx_splits (tx_id, category_id, amount)
       SELECT $1, c, a FROM unnest($2::bigint[], $3::numeric[]) WITH ORDINALITY AS x(c, a, n) ORDER BY n`,
      [id, parts.map((p) => p.categoryId), parts.map((p) => p.amount)],
    );
    await q.query(
      `UPDATE bank_tx SET category_id = NULL, category_by = 'user', chosen_at = NULL WHERE id = $1`,
      [id],
    );
  }

  /**
   * Rows `ids` go to or come from own account `to`, which the member must see, or an account outside the app.
   * Rows of `to` are paired only when the member may change that account.
   */
  private async transferTo(q: Queryable, scope: Scope, ids: number[], to: number | null, viewer: number) {
    if (to !== null) {
      if (scope.level('bank', to) === 'hidden') throw new NotFoundException(problem('common.noAccount'));
      const [same] = await q.query('SELECT 1 FROM bank_tx WHERE id = ANY($1::bigint[]) AND account_id = $2', [
        ids,
        to,
      ]);
      if (same) throw new BadRequestException(problem('bank.transferToItself'));
    }
    await chooseTransfer(q, ids, to, viewer, scope.ids('bank', 'write'));
  }

  private async writable(q: Queryable, scope: Scope, ids: number[], viewer: number) {
    const rows = await q.query<{ id: number; accountId: number }>(
      `SELECT id, account_id AS "accountId" FROM bank_tx
       WHERE id = ANY($1::bigint[]) AND NOT ${hiddenFrom('id', '$2')} FOR UPDATE`,
      [ids, viewer],
    );
    const accounts = new Map(rows.map((r) => [r.id, r.accountId]));
    for (const id of ids) scope.needRow('bank', accounts.get(id), 'write', 'bank.noTransaction');
  }

  private async setCategories(q: Queryable, m: Member, items: { id: number; categoryId: number | null }[]) {
    for (const c of new Set(items.map((i) => i.categoryId))) if (c !== null) await this.ownCategory(q, m, c);
    const ids = items.map((i) => i.id);
    await q.query('DELETE FROM bank_tx_splits WHERE tx_id = ANY($1::bigint[])', [ids]);
    const rows = await q.query(
      `UPDATE bank_tx t SET category_id = x.c, category_by = CASE WHEN x.c IS NULL THEN NULL ELSE 'user' END,
         chosen_at = CASE WHEN x.c IS NULL THEN NULL ELSE clock_timestamp() END
       FROM unnest($1::bigint[], $2::bigint[]) AS x(id, c) WHERE t.id = x.id RETURNING t.id`,
      [ids, items.map((i) => i.categoryId)],
    );
    return rows.length;
  }

  private scopeOf(m: Member | Scope): Promise<Scope> | Scope {
    return 'member' in m ? m : this.access.scope(m);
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
      if (found.some((f) => scope.level('bank', f.id) !== 'hidden'))
        throw new ForbiddenException(tr('bank.notYourStatement'));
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

  private async ownCategory(q: Queryable, m: Member, id: number) {
    const [c] = await q.query(
      `SELECT 1 FROM categories WHERE id = $1 AND household_id = $2 AND ${seesCategory('id', '$3')}`,
      [id, m.householdId, m.id],
    );
    if (!c) throw new NotFoundException(problem('common.noCategory'));
  }
}

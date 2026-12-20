import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { restoreBalance } from '../bank/balance.js';
import { detectTransfers } from '../bank/transfers.js';
import { Access, Imports, mayImport, type Member, type Scope } from '../common/access.js';
import { Lists, type ListQuery, type ListSpec } from '../common/list.js';
import { Db, type Queryable } from '../db/db.service.js';
import { PriceSync } from '../prices/price-sync.service.js';
import { catalystName } from '../prices/catalyst.js';
import { cleanIsin } from '../prices/isin.js';
import { IsinSymbols } from '../prices/isin-symbols.service.js';
import { cleanSymbol } from '../prices/symbols.js';
import { bondName, parseBondSymbol } from '../investments/bonds.js';
import { type AccountType, ACCOUNT_TYPE_NAMES, brokerOf } from '../investments/brokers.js';
import {
  type BrokerAdapter,
  type BrokerFile,
  BrokerFormatError,
  type ParsedOp,
  RawFile,
} from './adapters/adapter.js';
import { adaptersById, ADAPTERS, detect } from './adapters/index.js';
import { type BrokerMapping, brokerGrid, parseMapped } from './adapters/mapped.js';
import { pairTrades, redeem, sameSecurity, type SavedTrade } from './settle.js';
import { problem, tr } from '../i18n/texts.js';

export const IMPORTS: ListSpec = {
  select: `i.id, i.kind, i.adapter, i.filename, i.rows_new AS "rowsNew", i.rows_dup AS "rowsDup",
           i.date_from AS "dateFrom", i.date_to AS "dateTo", i.warnings, i.created_at AS "createdAt",
           i.bank_account_id AS bank, i.broker_account_id AS broker, i.user_id AS "userId"`,
  from: 'imports i',
  scope: (s) =>
    `${s.accounts('bank', 'i.bank_account_id')} OR ${s.accounts('broker', 'i.broker_account_id')}
     OR (i.bank_account_id IS NULL AND i.broker_account_id IS NULL AND ${s.household('i.household_id')}
         AND ${s.member('i.user_id')})`,
  key: 'i.id',
  sort: {
    createdAt: 'i.created_at',
    filename: 'lower(i.filename)',
    from: 'i.date_from',
    new: 'i.rows_new',
    dup: 'i.rows_dup',
  },
  defaultSort: '-createdAt',
  search: ['i.filename'],
};

export interface BrokerUpload {
  /** Adapter picked by the person; left out: recognised from the file. */
  adapter?: string;
  wrapper?: AccountType;
  /** Columns pointed at by the person for a file no adapter reads. */
  mapping?: BrokerMapping;
  /** Where the operations go; left out: the account with the number in the file, else the person's own fallback. */
  accountId?: number;
  /** A new account, also when the person has one of the same kind. */
  newAccount?: boolean;
  /** Reads and counts everything, saves nothing. */
  preview?: boolean;
}

/** The file was not saved: the person has to pick the adapter or point at the columns. */
export interface ImportQuestion {
  needs: 'adapter' | 'mapping';
  message: string;
  candidates: { id: string; name: string }[];
  grid: string[][];
}

export interface ImportResult {
  needs?: undefined;
  id: number;
  adapter: string;
  accountId: number;
  accountName: string;
  rowsNew: number;
  rowsDup: number;
  replacedManual: number;
  dateFrom: string;
  dateTo: string;
  counts: Record<string, number>;
  warnings: string[];
}

/** What an upload would do, shown before it is saved. */
export interface ImportPreview extends ImportResult {
  preview: true;
  /** Of the file: `Historia finansowa`. */
  kindName: string;
  /** The account the file belongs to by its number, or the only one at this broker; null: a new one. */
  match: number | null;
  /** Accounts at this broker the person may add to. */
  accounts: { id: number; name: string; wrapper: AccountType; confirmed: boolean }[];
  /** Newest first. */
  rows: Pick<ParsedOp, 'time' | 'type' | 'redemption' | 'name' | 'quantity' | 'amount'>[];
  /** Operations in the file, of which `rows` are the newest. */
  count: number;
  currency: string;
  broker: string;
  unrecognized: { source: string; text: string }[];
  unrecognizedCount: number;
}

/** Carries the counts out of a transaction that must leave nothing behind. */
class Preview extends Error {
  constructor(readonly result: ImportResult) {
    super('preview');
  }
}
const PREVIEW_ROWS = 8;

/**
 * Creates missing instruments and returns symbol -> id. The instrument is shared by the whole server, so it gets only
 * its symbol; a name from a file is private and stays with the household. Rows go in by symbol and existing ones are
 * not locked, so uploads of two households at once never wait for each other in a circle.
 */
export async function upsertInstruments(
  q: Queryable,
  householdId: number,
  items: { symbol: string; name?: string | null }[],
): Promise<Map<string, number>> {
  const names = new Map<string, string | null>();
  for (const i of items) {
    const s = cleanSymbol(i.symbol);
    names.set(s, i.name ?? names.get(s) ?? null);
  }
  const symbols = [...names.keys()].sort();
  const bonds = symbols.map(parseBondSymbol);
  await q.query(
    `INSERT INTO instruments (symbol, name, kind, currency, price_status)
     SELECT s, n, CASE WHEN b THEN 'bond' END, CASE WHEN b THEN 'PLN' END, CASE WHEN b THEN 'ok' ELSE 'pending' END
     FROM unnest($1::text[], $2::text[], $3::bool[]) AS t(s, n, b)
     ON CONFLICT (symbol) DO NOTHING`,
    [symbols, symbols.map((s, k) => (bonds[k] ? bondName(bonds[k]) : s)), bonds.map((b) => b !== null)],
  );
  const rows = await q.query<{ id: number; symbol: string }>(
    'SELECT id, symbol FROM instruments WHERE symbol = ANY($1)',
    [symbols],
  );
  const ids = new Map(rows.map((r) => [r.symbol, r.id]));
  const named = symbols.flatMap((s, k) => {
    const name = names.get(s);
    return name && name !== s && !bonds[k] ? [{ id: ids.get(s)!, name }] : [];
  });
  if (named.length) {
    await q.query(
      `INSERT INTO instrument_notes AS n (household_id, instrument_id, name)
       SELECT $1, * FROM unnest($2::bigint[], $3::text[])
       ON CONFLICT (household_id, instrument_id) DO UPDATE SET name = coalesce(n.name, excluded.name)`,
      [householdId, named.map((n) => n.id), named.map((n) => n.name)],
    );
  }
  return ids;
}

/**
 * Operations with the ticker found for their ISIN instead of the name-made symbol, unless someone set the
 * price source of the name-made instrument by hand. `moved`: name-made symbol -> ticker.
 */
async function withTickers(q: Queryable, householdId: number, ops: ParsedOp[], tickers: Map<string, string>) {
  const moved = new Map<string, string>();
  for (const o of ops) {
    const ticker = tickers.get(cleanIsin(o.isin) ?? '');
    if (o.symbol && ticker && cleanSymbol(o.symbol) !== ticker) moved.set(cleanSymbol(o.symbol), ticker);
  }
  if (!moved.size) return { ops, moved };
  const manual = await q.query<{ symbol: string }>(
    'SELECT symbol FROM instruments_of($2) WHERE symbol = ANY($1) AND yahoo_symbol IS NOT NULL',
    [[...moved.keys()], householdId],
  );
  for (const r of manual) moved.delete(r.symbol);
  return {
    ops: ops.map((o) => {
      const ticker = o.symbol && moved.get(cleanSymbol(o.symbol));
      return ticker ? { ...o, symbol: ticker } : o;
    }),
    moved,
  };
}

/**
 * Quotes of a listed bond are asked for by its ISIN, which only the file of the household says. The household gets
 * the quotes of that ISIN, unless it picked a source by hand; others with the same name are not touched.
 */
async function linkBonds(q: Queryable, householdId: number, ops: ParsedOp[]) {
  const links = new Map<string, string>();
  for (const o of ops) {
    const [name, isin] = [catalystName(o.symbol ?? ''), cleanIsin(o.isin)];
    if (name && isin) links.set(cleanSymbol(o.symbol!), isin);
  }
  if (!links.size) return;
  const symbols = [...links.keys()].sort();
  const isins = symbols.map((s) => links.get(s)!);
  await q.query(
    `INSERT INTO instruments (symbol, name, yahoo_symbol, isin)
     SELECT '=' || s || '|' || x, '=' || s || '|' || x, s, x FROM unnest($1::text[], $2::text[]) AS t(s, x)
     ON CONFLICT (symbol) DO NOTHING`,
    [symbols, isins],
  );
  await q.query(
    `INSERT INTO instrument_notes AS n (household_id, instrument_id, source_id)
     SELECT $1, i.id, m.id FROM unnest($2::text[], $3::text[]) AS t(s, x)
     JOIN instruments m ON m.symbol = '=' || s || '|' || x JOIN instruments i ON i.symbol = s
     ON CONFLICT (household_id, instrument_id) DO UPDATE SET source_id = excluded.source_id
       WHERE n.source_id IS NULL OR EXISTS (SELECT 1 FROM instruments o WHERE o.id = n.source_id AND o.isin IS NOT NULL)`,
    [householdId, symbols, isins],
  );
}

/** Operations saved before the ticker was known follow it, so one security stays one holding. */
async function moveToTickers(q: Queryable, accountId: number, moved: Map<string, string>) {
  if (!moved.size) return;
  await q.query(
    `UPDATE broker_ops o SET instrument_id = t.id
     FROM unnest($2::text[], $3::text[]) AS m(old, new)
     JOIN instruments f ON f.symbol = m.old
     JOIN instruments t ON t.symbol = m.new
     WHERE o.account_id = $1 AND o.instrument_id = f.id`,
    [accountId, [...moved.keys()], [...moved.values()]],
  );
}

/**
 * Exports that name a security shortly get the instrument the account already has under a similar name,
 * e.g. a dividend of `FORESTX` for the shares bought as `FOREST`.
 */
async function knownNames(q: Queryable, accountId: number, ops: ParsedOp[]): Promise<ParsedOp[]> {
  if (!ops.some((o) => o.dayOnly && o.symbol && !o.isin)) return ops;
  const known = await q.query<{ name: string; symbol: string }>(
    `SELECT DISTINCT x.name, i.symbol FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
     JOIN LATERAL instruments_of(a.household_id) i ON i.id = o.instrument_id
     CROSS JOIN LATERAL (VALUES (i.name), (split_part(i.symbol, '.', 1))) AS x(name)
     WHERE o.account_id = $1 AND o.type = 'buy'`,
    [accountId],
  );
  return ops.map((o) => {
    const same = o.dayOnly && o.symbol && !o.isin && o.name ? sameSecurity(o.name, known) : null;
    return same ? { ...o, symbol: same.symbol } : o;
  });
}

/**
 * Leaves out trades the account already has from the other export of the same broker, and removes the
 * saved day-only ones for which this file brings the time. `replaced`: kinds of the removed rows.
 */
async function joinExports(q: Queryable, accountId: number, ops: ParsedOp[]) {
  const trades = ops.filter((o) => o.type === 'buy' || o.type === 'sell');
  if (!trades.length) return { ops, replaced: [] };
  const days = trades.map((o) => o.time.slice(0, 10)).sort();
  const saved = await q.query<SavedTrade>(
    `SELECT o.external_id AS "externalId", i.symbol, o.type, o.time::date::text AS day,
            o.quantity::float8 AS quantity, o.price::float8 AS price, o.time::time = '00:00' AS "dayOnly"
     FROM broker_ops o JOIN instruments i ON i.id = o.instrument_id
     WHERE o.account_id = $1 AND o.source = 'file' AND o.type IN ('buy', 'sell') AND o.price IS NOT NULL
       AND o.time::date BETWEEN $2 AND $3
     ORDER BY o.time, o.id`,
    [accountId, days[0], days.at(-1)],
  );
  const clean = ops.map((o) => (o.symbol ? { ...o, symbol: cleanSymbol(o.symbol) } : o));
  const { skip, replace } = pairTrades(clean, saved);
  const own = (id: string) => id.replace(/\|fee$/, '');
  const removed = replace.size
    ? await q.query<{ type: string }>(
        `DELETE FROM broker_ops WHERE account_id = $1 AND external_id = ANY($2) RETURNING type`,
        [accountId, [...replace].flatMap((id) => [id, `${id}|fee`])],
      )
    : [];
  return { ops: ops.filter((o) => !skip.has(own(o.externalId))), replaced: removed.map((r) => r.type) };
}

/** Bonds held before a redemption and the usual price paid for one. */
async function heldBefore(q: Queryable, accountId: number, o: ParsedOp) {
  const [row] = await q.query<{ quantity: number; price: number | null }>(
    `SELECT coalesce(sum(CASE WHEN o.type = 'buy' THEN o.quantity ELSE -o.quantity END), 0)::float8 AS quantity,
            (percentile_disc(0.5) WITHIN GROUP (ORDER BY o.price) FILTER (WHERE o.type = 'buy'))::float8 AS price
     FROM broker_ops o JOIN instruments i ON i.id = o.instrument_id
     WHERE o.account_id = $1 AND i.symbol = $2 AND o.type IN ('buy', 'sell')
       AND o.time::date <= $3::date AND o.external_id <> $4`,
    [accountId, cleanSymbol(o.symbol!), o.time.slice(0, 10), o.externalId],
  );
  return row;
}

/** Whose upload it is and where it went. */
interface Upload {
  bank: number | null;
  broker: number | null;
  userId: number | null;
}

/** The administrator takes back every upload of an account they may change, an importer only their own. */
function mayUndo(scope: Scope, u: Upload): boolean {
  const need = scope.mine(u.userId) ? 'upload' : 'write';
  if (u.bank) return scope.allows('bank', u.bank, need);
  if (u.broker) return scope.allows('broker', u.broker, need);
  return scope.mine(u.userId) && mayImport(scope.member);
}

/** Where an upload goes and what it is. */
export interface ImportTarget {
  wrapper?: AccountType;
  accountId?: number;
  newAccount?: boolean;
  adapter: string;
  broker: string;
  source: 'file' | 'mail';
}

@Injectable()
export class ImportsService {
  constructor(
    private readonly db: Db,
    private readonly lists: Lists,
    private readonly sync: PriceSync,
    private readonly access: Access,
    private readonly isins: IsinSymbols,
  ) {}

  async list(m: Member, query: ListQuery) {
    const scope = await this.access.scope(m);
    const page = await this.lists.page<Upload>(IMPORTS, scope, query);
    return {
      ...page,
      items: page.items.map(({ bank, broker, userId, ...u }) => ({
        ...u,
        canChange: mayUndo(scope, { bank, broker, userId }),
      })),
    };
  }

  /** Takes back one upload together with every operation it brought. */
  @Imports()
  async undo(m: Member, id: number): Promise<void> {
    const scope = await this.access.scope(m);
    await this.db.tx(async (q) => {
      const [row] = await q.query<Upload & { kind: string }>(
        `SELECT kind, bank_account_id AS bank, broker_account_id AS broker, user_id AS "userId"
         FROM imports WHERE id = $1 AND household_id = $2 FOR UPDATE`,
        [id, m.householdId],
      );
      const missing = tr('imports.noImport');
      if (row?.bank) scope.needRow('bank', row.bank, 'upload', missing);
      else if (row?.broker) scope.needRow('broker', row.broker, 'upload', missing);
      else if (!row || !scope.mine(row.userId)) throw new NotFoundException(missing);
      if (!mayUndo(scope, row)) throw new ForbiddenException(problem('imports.onlyOwnUploads'));
      await q.query('DELETE FROM broker_ops WHERE import_id = $1', [id]);
      if (row.bank) await restoreBalance(q, row.bank, id);
      await q.query('DELETE FROM imports WHERE id = $1', [id]);
      if (row.kind === 'bank') await detectTransfers(q, m.householdId, true);
    });
  }

  /**
   * Reads a brokerage file with the adapter that recognises it, or asks: which adapter, when two fit
   * equally; which columns, when none does.
   */
  @Imports()
  async importFile(
    m: Member,
    upload: { name: string; data: Uint8Array },
    opts: BrokerUpload = {},
  ): Promise<ImportResult | ImportPreview | ImportQuestion> {
    const file = new RawFile(upload.name, upload.data);
    let adapter: BrokerAdapter | undefined;
    let parsed: BrokerFile;
    try {
      if (opts.mapping) parsed = parseMapped(file, opts.mapping);
      else {
        const among = opts.adapter ? adaptersById(opts.adapter) : ADAPTERS;
        if (!among.length) throw new BrokerFormatError(tr('imports.unknownFormat'));
        const found = detect(file, among);
        if (!found.length && opts.adapter) throw new BrokerFormatError(this.notOf(file, among));
        if (!found.length) return this.question(file, 'mapping');
        if (found.length > 1 && found[1].score >= found[0].score - 0.1) {
          return this.question(
            file,
            'adapter',
            found.map((f) => f.adapter),
          );
        }
        adapter = found[0].adapter;
        parsed = adapter.read(file);
      }
    } catch (e) {
      throw new BadRequestException(e instanceof BrokerFormatError ? e.message : tr('imports.unreadable'));
    }
    const target = {
      wrapper: opts.wrapper,
      accountId: opts.accountId,
      newAccount: opts.newAccount,
      adapter: adapter?.integration ?? 'mapped',
      broker: adapter?.broker ?? 'other',
      source: 'file' as const,
    };
    return opts.preview
      ? this.preview(m, upload.name, parsed, { ...target, kindName: adapter?.kind.name ?? '' })
      : this.importParsed(m, upload.name, parsed, target);
  }

  /** A file of another broker than the one picked, named when it is known. */
  private notOf(file: RawFile, among: readonly BrokerAdapter[]): string {
    const other = detect(file)[0]?.adapter;
    const name = brokerOf(among[0].broker).name;
    return other
      ? tr('imports.otherBroker', { name, other: other.name })
      : tr('imports.notThisFile', { name: among[0].name, steps: among[0].kind.steps.join(' ') });
  }

  private async preview(
    m: Member,
    filename: string,
    parsed: BrokerFile,
    o: ImportTarget & { kindName: string },
  ): Promise<ImportPreview> {
    const scope = await this.access.scope(m);
    const accounts = await this.db.query<ImportPreview['accounts'][number] & { number: string }>(
      `SELECT id, name, number, wrapper, kind_confirmed AS confirmed FROM broker_accounts
       WHERE id = ANY($1::bigint[]) AND broker = $2 ORDER BY id`,
      [scope.ids('broker', 'upload'), o.broker],
    );
    const byNumber = parsed.account ? accounts.find((a) => a.number === parsed.account) : undefined;
    // Without a number in the file the only own or shared account at the broker is the likely one; the person may
    // change it.
    const likely = accounts.filter((a) => scope.likely('broker', a.id));
    const match = byNumber ?? (!parsed.account && likely.length === 1 ? likely[0] : undefined);
    const accountId = o.newAccount ? undefined : (o.accountId ?? match?.id);
    let result: ImportResult | undefined;
    try {
      await this.importParsed(m, filename, parsed, {
        ...o,
        accountId,
        newAccount: !accountId,
        preview: true,
      });
    } catch (e) {
      if (!(e instanceof Preview)) throw e;
      result = e.result;
    }
    const unread = parsed.unrecognized ?? [];
    return {
      ...result!,
      preview: true,
      kindName: o.kindName,
      match: match?.id ?? null,
      accounts: accounts.map(({ id, name, wrapper, confirmed }) => ({ id, name, wrapper, confirmed })),
      currency: parsed.currency,
      broker: o.broker,
      rows: parsed.ops
        .slice(-PREVIEW_ROWS)
        .reverse()
        .map(({ time, type, redemption, name, quantity, amount }) => ({
          time,
          type,
          redemption,
          name,
          quantity,
          amount,
        })),
      count: parsed.ops.length,
      unrecognized: unread.slice(0, 20),
      unrecognizedCount: unread.length,
    };
  }

  private question(
    file: RawFile,
    needs: ImportQuestion['needs'],
    candidates: BrokerAdapter[] = [],
  ): ImportQuestion {
    let grid: string[][] = [];
    try {
      grid = brokerGrid(file);
    } catch {
      // An unreadable file still gets the question; the grid stays empty.
    }
    return {
      needs,
      message: needs === 'adapter' ? tr('imports.severalFormats') : tr('imports.layoutUnknown'),
      candidates: candidates.map((a) => ({ id: a.id, name: a.name })),
      grid,
    };
  }

  /**
   * Saves operations already read from a file or a mail. `mail` ones never replace typed-in trades;
   * a history file replaces them later anyway.
   */
  async importParsed(
    m: Member,
    filename: string,
    parsed: BrokerFile,
    o: ImportTarget & { preview?: boolean },
  ): Promise<ImportResult> {
    const { wrapper, source } = o;
    const kind = wrapper ?? 'regular';
    const warnings = [...parsed.warnings];

    const scope = await this.access.scope(m);
    const tickers = await this.isins.resolve(
      m.householdId,
      parsed.ops.flatMap((o) =>
        o.isin && o.symbol
          ? [{ isin: o.isin, symbol: o.symbol, market: /\.([A-Z]{2})$/.exec(o.symbol)?.[1] ?? null }]
          : [],
      ),
    );
    const result = await this.db.tx(async (q) => {
      const account = o.accountId
        ? await this.chosenAccount(q, scope, o.accountId, wrapper)
        : await this.accountOf(q, m, scope, parsed, o.broker, kind, wrapper !== undefined, !!o.newAccount);
      if (account.currency !== parsed.currency && !parsed.currencyGuessed) {
        warnings.push(tr('imports.wrongCurrency', { currency: account.currency, inFile: parsed.currency }));
      }
      const dates = parsed.ops.map((o) => o.time.slice(0, 10));
      const [imp] = await q.query<{ id: number }>(
        `INSERT INTO imports (household_id, user_id, broker_account_id, kind, adapter, filename, date_from, date_to)
         VALUES ($1, $2, $3, 'broker', $4, $5, $6, $7) RETURNING id`,
        [m.householdId, m.id, account.id, o.adapter, filename.slice(0, 200), dates[0], dates.at(-1)],
      );
      const { ops: named, moved } = await withTickers(
        q,
        m.householdId,
        await knownNames(q, account.id, parsed.ops),
        tickers,
      );
      const insert = (ops: ParsedOp[]) =>
        this.insertOps(q, m.householdId, account.id, imp.id, ops, source, o.adapter);
      await upsertInstruments(
        q,
        m.householdId,
        named.flatMap((x) => (x.symbol ? [{ symbol: x.symbol, name: x.name }] : [])),
      );
      await linkBonds(q, m.householdId, named);
      await moveToTickers(q, account.id, moved);
      const { ops, replaced } = await joinExports(q, account.id, named);
      const added = await insert(ops.filter((x) => !x.redemption));
      let total = named.length;
      // Bonds are paid back once every purchase is known, in the order of days.
      for (const r of ops.filter((x) => x.redemption).sort((a, b) => a.time.localeCompare(b.time))) {
        const before = await heldBefore(q, account.id, r);
        if (!before.quantity) warnings.push(tr('imports.redeemedUnknown', { name: r.name ?? '' }));
        const parts = redeem(r, before.quantity, before.price);
        total += parts.length - 1;
        added.push(...(await insert(parts)));
      }
      // A trade whose time became known is not a new one.
      for (const t of replaced) if (added.includes(t)) added.splice(added.indexOf(t), 1);
      const replacedManual = source === 'file' ? await this.dropManualTwins(q, account.id, imp.id) : 0;
      if (replacedManual) {
        warnings.push(tr('imports.manualReplaced', { count: replacedManual }));
      }
      await q.query('UPDATE imports SET rows_new = $2, rows_dup = $3, warnings = $4 WHERE id = $1', [
        imp.id,
        added.length,
        total - added.length,
        JSON.stringify(warnings),
      ]);
      const counts: Record<string, number> = {};
      for (const t of added) counts[t] = (counts[t] ?? 0) + 1;
      const done: ImportResult = {
        id: imp.id,
        adapter: o.adapter,
        accountId: account.id,
        accountName: account.name,
        rowsNew: added.length,
        rowsDup: total - added.length,
        replacedManual,
        dateFrom: dates[0],
        dateTo: dates.at(-1)!,
        counts,
        warnings,
      };
      if (o.preview) throw new Preview(done);
      return done;
    });
    void this.sync.run();
    return result;
  }

  /**
   * The account a file belongs to: by the number printed in it at this broker, else the person's own
   * fallback account of that kind (`plik-<kind>` predates households). Created when missing.
   */
  private async accountOf(
    q: Queryable,
    m: Member,
    scope: Scope,
    parsed: BrokerFile,
    broker: string,
    kind: AccountType,
    kindKnown: boolean,
    fresh: boolean,
  ) {
    // An account hidden from the member answers like a number the household does not know.
    const byNumber = async (number: string) => {
      const found = await q.query<{ id: number }>(
        'SELECT id FROM broker_accounts WHERE household_id = $1 AND broker = $2 AND number = $3 ORDER BY id',
        [m.householdId, broker, number],
      );
      return (
        found.find((f) => scope.likely('broker', f.id)) ??
        found.find((f) => scope.allows('broker', f.id, 'upload')) ??
        found.find((f) => scope.level('broker', f.id) !== 'hidden')
      );
    };
    let number = parsed.account ?? `plik-${kind}`;
    let found = await byNumber(number);
    if (!parsed.account && !(found && scope.likely('broker', found.id))) {
      number = `plik-${kind}-${m.id}`;
      found = await byNumber(number);
    }
    if (fresh && !parsed.account && found) {
      number = `plik-${kind}-${m.id}-${Date.now()}`;
      found = undefined;
    }
    if (found && !scope.allows('broker', found.id, 'upload')) {
      throw new ForbiddenException(problem('imports.notYourAccount'));
    }
    if (found) {
      const [account] = await q.query<{ id: number; name: string; currency: string }>(
        `UPDATE broker_accounts SET wrapper = CASE WHEN $3 THEN $2 ELSE wrapper END,
                kind_confirmed = kind_confirmed OR $3 WHERE id = $1
         RETURNING id, name, currency`,
        [found.id, kind, kindKnown],
      );
      return account;
    }
    const name = `${broker === 'other' ? tr('imports.accountFromFile') : brokerOf(broker).name}${
      kind === 'regular' ? '' : ` ${ACCOUNT_TYPE_NAMES[kind]}`
    }${parsed.currency === 'PLN' ? '' : ` ${parsed.currency}`}`;
    const [account] = await q.query<{ id: number; name: string; currency: string }>(
      `INSERT INTO broker_accounts (household_id, user_id, broker, number, name, currency, wrapper, kind_confirmed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, name, currency`,
      [m.householdId, m.id, broker, number, name, parsed.currency, kind, kindKnown],
    );
    return account;
  }

  /** An account the person picked for a file without an account number. */
  private async chosenAccount(q: Queryable, scope: Scope, id: number, wrapper?: AccountType) {
    scope.need('broker', id, 'upload');
    const [account] = await q.query<{ id: number; name: string; currency: string }>(
      `UPDATE broker_accounts SET wrapper = coalesce($2, wrapper), kind_confirmed = kind_confirmed OR $2 IS NOT NULL
       WHERE id = $1 RETURNING id, name, currency`,
      [id, wrapper ?? null],
    );
    return account;
  }

  private async insertOps(
    q: Queryable,
    householdId: number,
    accountId: number,
    importId: number,
    ops: ParsedOp[],
    source: 'file' | 'mail',
    adapter: string,
  ): Promise<string[]> {
    const withSymbol = ops.filter((o) => o.symbol).map((o) => ({ symbol: o.symbol!, name: o.name }));
    const ids = await upsertInstruments(q, householdId, withSymbol);
    const rows = ops.map((o) => ({ ...o, instrument: o.symbol ? ids.get(cleanSymbol(o.symbol)) : null }));
    const added = await q.query<{ type: string }>(
      `INSERT INTO broker_ops (account_id, import_id, source, adapter, instrument_id, external_id, type, raw_type,
                               time, quantity, price, amount, comment, currency, fx_rate, fx_source)
       SELECT $1, $2, $4, $5, x.instrument, x."externalId", x.type, x."rawType",
              x.time, x.quantity, x.price, x.amount, x.comment, coalesce(x."priceCurrency", i.currency), r.rate,
              CASE WHEN r.rate IS NULL THEN 'nbp' ELSE 'account' END
       FROM jsonb_to_recordset($3::jsonb) AS x(instrument bigint, "externalId" text, type text, "rawType" text,
              time timestamp, quantity numeric, price numeric, "priceCurrency" text, amount numeric, comment text)
       LEFT JOIN instruments_of($6) i ON i.id = x.instrument
       CROSS JOIN LATERAL (SELECT CASE WHEN x.type IN ('buy', 'sell') AND x.quantity > 0 AND x.price > 0
              AND x.amount <> 0 THEN abs(x.amount) / (x.quantity * x.price) END AS rate) r
       ON CONFLICT DO NOTHING RETURNING type`,
      [accountId, importId, JSON.stringify(rows), source, adapter, householdId],
    );
    return added.map((r) => r.type);
  }

  /** The file is the better source: trades typed in earlier for the same day and size give way to it. */
  private async dropManualTwins(q: Queryable, accountId: number, importId: number): Promise<number> {
    const rows = await q.query(
      `WITH file AS (
         SELECT instrument_id, type, time::date AS d, sum(quantity) AS qty, sum(amount) AS amt FROM broker_ops
         WHERE account_id = $1 AND source = 'file' GROUP BY 1, 2, 3
         HAVING bool_or(import_id = $2)
       ), typed AS (
         SELECT instrument_id, type, time::date AS d, sum(quantity) AS qty, sum(amount) AS amt FROM broker_ops
         WHERE account_id = $1 AND source <> 'file' GROUP BY 1, 2, 3
       ), twins AS (
         SELECT t.* FROM typed t JOIN file f USING (type, d)
         WHERE t.instrument_id IS NOT DISTINCT FROM f.instrument_id
           AND CASE WHEN t.qty IS NULL THEN abs(t.amt - f.amt) < 0.02 ELSE abs(t.qty - f.qty) <= 0.0001 * f.qty END
       )
       DELETE FROM broker_ops o USING twins t
       WHERE o.account_id = $1 AND o.source <> 'file' AND o.type = t.type AND o.time::date = t.d
         AND o.instrument_id IS NOT DISTINCT FROM t.instrument_id
       RETURNING o.id`,
      [accountId, importId],
    );
    return rows.length;
  }
}

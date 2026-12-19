import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { restoreBalance } from '../bank/balance.js';
import { detectTransfers } from '../bank/transfers.js';
import { Access, type Member, mayWrite, type Scope, Writes } from '../common/access.js';
import { Lists, type ListQuery, type ListSpec } from '../common/list.js';
import { Db, type Queryable } from '../db/db.service.js';
import { PriceSync } from '../prices/price-sync.service.js';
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
import { adapterById, ADAPTERS, detect } from './adapters/index.js';
import { type BrokerMapping, brokerGrid, parseMapped } from './adapters/mapped.js';

export const IMPORTS: ListSpec = {
  select: `i.id, i.kind, i.adapter, i.filename, i.rows_new AS "rowsNew", i.rows_dup AS "rowsDup",
           i.date_from AS "dateFrom", i.date_to AS "dateTo", i.warnings, i.created_at AS "createdAt",
           i.bank_account_id AS bank, i.broker_account_id AS broker`,
  from: 'imports i',
  scope: (s) =>
    `${s.accounts('bank', 'i.bank_account_id')} OR ${s.accounts('broker', 'i.broker_account_id')}
     OR (i.bank_account_id IS NULL AND i.broker_account_id IS NULL AND ${s.household('i.household_id')}
         AND ${s.member('i.user_id')})`,
  key: 'i.id',
  sort: { createdAt: 'i.created_at', filename: 'i.filename' },
  defaultSort: '-createdAt',
  search: ['i.filename'],
};

export interface BrokerUpload {
  /** Adapter picked by the person; left out: recognised from the file. */
  adapter?: string;
  wrapper?: AccountType;
  /** Columns pointed at by the person for a file no adapter reads. */
  mapping?: BrokerMapping;
  /** Where operations of a file without an account number go; left out: the person's own fallback. */
  accountId?: number;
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

/** Creates missing instruments and returns symbol -> id. */
export async function upsertInstruments(
  q: Queryable,
  items: { symbol: string; name?: string | null }[],
): Promise<Map<string, number>> {
  const names = new Map<string, string | null>();
  for (const i of items) {
    const s = cleanSymbol(i.symbol);
    names.set(s, i.name ?? names.get(s) ?? null);
  }
  const symbols = [...names.keys()];
  const bonds = symbols.map(parseBondSymbol);
  const rows = await q.query<{ id: number; symbol: string }>(
    `INSERT INTO instruments AS i (symbol, name, kind, currency, price_status)
     SELECT s, coalesce(n, s), CASE WHEN b THEN 'bond' END, CASE WHEN b THEN 'PLN' END,
            CASE WHEN b THEN 'ok' ELSE 'pending' END
     FROM unnest($1::text[], $2::text[], $3::bool[]) AS t(s, n, b)
     ON CONFLICT (symbol) DO UPDATE SET name = CASE WHEN i.name = i.symbol THEN excluded.name ELSE i.name END
     RETURNING id, symbol`,
    [
      symbols,
      symbols.map((s, k) => (bonds[k] ? bondName(bonds[k]) : names.get(s))),
      bonds.map((b) => b !== null),
    ],
  );
  return new Map(rows.map((r) => [r.symbol, r.id]));
}

/**
 * Operations with the ticker found for their ISIN instead of the name-made symbol, unless someone set the
 * price source of the name-made instrument by hand. `moved`: name-made symbol -> ticker.
 */
async function withTickers(q: Queryable, ops: ParsedOp[], tickers: Map<string, string>) {
  const moved = new Map<string, string>();
  for (const o of ops) {
    const ticker = tickers.get(cleanIsin(o.isin) ?? '');
    if (o.symbol && ticker && cleanSymbol(o.symbol) !== ticker) moved.set(cleanSymbol(o.symbol), ticker);
  }
  if (!moved.size) return { ops, moved };
  const manual = await q.query<{ symbol: string }>(
    'SELECT symbol FROM instruments WHERE symbol = ANY($1) AND yahoo_symbol IS NOT NULL',
    [[...moved.keys()]],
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

/** Operations saved before the ticker was known follow it, so one security stays one holding. */
async function moveToTickers(q: Queryable, accountId: number, moved: Map<string, string>) {
  if (!moved.size) return;
  await q.query(
    `UPDATE broker_ops o SET instrument_id = t.id
     FROM unnest($2::text[], $3::text[]) AS m(old, new)
     JOIN instruments f ON f.symbol = m.old AND f.yahoo_symbol IS NULL
     JOIN instruments t ON t.symbol = m.new
     WHERE o.account_id = $1 AND o.instrument_id = f.id`,
    [accountId, [...moved.keys()], [...moved.values()]],
  );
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
    const page = await this.lists.page<{ bank: number | null; broker: number | null }>(IMPORTS, scope, query);
    return {
      ...page,
      items: page.items.map(({ bank, broker, ...u }) => ({
        ...u,
        canChange: bank
          ? scope.allows('bank', bank, 'write')
          : broker
            ? scope.allows('broker', broker, 'write')
            : mayWrite(m),
      })),
    };
  }

  /** Takes back one upload together with every operation it brought. */
  @Writes()
  async undo(m: Member, id: number): Promise<void> {
    const scope = await this.access.scope(m);
    await this.db.tx(async (q) => {
      const [row] = await q.query<{
        kind: string;
        bank: number | null;
        broker: number | null;
        userId: number | null;
      }>(
        `SELECT kind, bank_account_id AS bank, broker_account_id AS broker, user_id AS "userId"
         FROM imports WHERE id = $1 AND household_id = $2 FOR UPDATE`,
        [id, m.householdId],
      );
      const missing = 'Nie ma takiego wgrania.';
      if (row?.bank) scope.needRow('bank', row.bank, 'write', missing);
      else if (row?.broker) scope.needRow('broker', row.broker, 'write', missing);
      else if (!row || !scope.mine(row.userId)) throw new NotFoundException(missing);
      await q.query('DELETE FROM broker_ops WHERE import_id = $1', [id]);
      if (row.bank) await restoreBalance(q, row.bank, id);
      await q.query('DELETE FROM imports WHERE id = $1', [id]);
      if (row.kind === 'bank') await detectTransfers(q, m.householdId, true);
    });
  }

  /** Lists the formats the import reads, for the import screen. */
  adapters() {
    return ADAPTERS.map((a) => ({
      id: a.id,
      broker: a.broker,
      name: a.name,
      verified: a.verified,
      hint: a.hint,
      accept: a.accept,
    }));
  }

  /**
   * Reads a brokerage file with the adapter that recognises it, or asks: which adapter, when two fit
   * equally; which columns, when none does.
   */
  @Writes()
  async importFile(
    m: Member,
    upload: { name: string; data: Uint8Array },
    opts: BrokerUpload = {},
  ): Promise<ImportResult | ImportQuestion> {
    const file = new RawFile(upload.name, upload.data);
    let adapter: BrokerAdapter | undefined;
    let parsed: BrokerFile;
    try {
      if (opts.mapping) parsed = parseMapped(file, opts.mapping);
      else {
        const picked = opts.adapter ? adapterById(opts.adapter) : undefined;
        if (opts.adapter && !picked) throw new BrokerFormatError('Nie znam takiego formatu pliku.');
        const found = picked ? [{ adapter: picked, score: 1 }] : detect(file);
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
      throw new BadRequestException(
        e instanceof BrokerFormatError
          ? e.message
          : 'Nie mogę odczytać tego pliku. Wgraj eksport historii rachunku od maklera (.xlsx lub .csv).',
      );
    }
    return this.importParsed(m, upload.name, parsed, {
      wrapper: opts.wrapper,
      accountId: opts.accountId,
      adapter: adapter?.id ?? 'mapped',
      broker: adapter?.broker ?? 'other',
      source: 'file',
    });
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
      message:
        needs === 'adapter'
          ? 'Ten plik pasuje do kilku formatów. Wybierz, od którego maklera pochodzi.'
          : 'Nie rozpoznaję układu tego pliku. Wskaż kolumny ręcznie.',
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
    o: {
      wrapper?: AccountType;
      accountId?: number;
      adapter: string;
      broker: string;
      source: 'file' | 'mail';
    },
  ): Promise<ImportResult> {
    const { wrapper, source } = o;
    const kind = wrapper ?? parsed.wrapper ?? 'regular';
    const warnings = [...parsed.warnings];

    const scope = await this.access.scope(m);
    const tickers = await this.isins.resolve(
      parsed.ops.flatMap((o) =>
        o.isin && o.symbol ? [{ isin: o.isin, market: /\.([A-Z]{2})$/.exec(o.symbol)?.[1] ?? null }] : [],
      ),
    );
    const result = await this.db.tx(async (q) => {
      const account = o.accountId
        ? await this.chosenAccount(q, scope, o.accountId, wrapper)
        : await this.accountOf(
            q,
            m,
            scope,
            parsed,
            o.broker,
            kind,
            wrapper !== undefined || parsed.wrapper !== null,
          );
      if (account.currency !== parsed.currency && !parsed.currencyGuessed) {
        warnings.push(
          `Rachunek ma walutę ${account.currency}, a plik podaje ${parsed.currency}. Sprawdź ją przy rachunku.`,
        );
      }
      const dates = parsed.ops.map((o) => o.time.slice(0, 10));
      const [imp] = await q.query<{ id: number }>(
        `INSERT INTO imports (household_id, user_id, broker_account_id, kind, adapter, filename, date_from, date_to)
         VALUES ($1, $2, $3, 'broker', $4, $5, $6, $7) RETURNING id`,
        [m.householdId, m.id, account.id, o.adapter, filename.slice(0, 200), dates[0], dates.at(-1)],
      );
      const { ops, moved } = await withTickers(q, parsed.ops, tickers);
      const added = await this.insertOps(q, account.id, imp.id, ops, source, o.adapter);
      await moveToTickers(q, account.id, moved);
      const replacedManual = source === 'file' ? await this.dropManualTwins(q, account.id, imp.id) : 0;
      if (replacedManual) {
        warnings.push(`Ręcznie dodane transakcje (${replacedManual}) były też w pliku. Zostały te z pliku.`);
      }
      await q.query('UPDATE imports SET rows_new = $2, rows_dup = $3, warnings = $4 WHERE id = $1', [
        imp.id,
        added.length,
        parsed.ops.length - added.length,
        JSON.stringify(warnings),
      ]);
      const counts: Record<string, number> = {};
      for (const t of added) counts[t] = (counts[t] ?? 0) + 1;
      return {
        id: imp.id,
        adapter: o.adapter,
        accountId: account.id,
        accountName: account.name,
        rowsNew: added.length,
        rowsDup: parsed.ops.length - added.length,
        replacedManual,
        dateFrom: dates[0],
        dateTo: dates.at(-1)!,
        counts,
        warnings,
      };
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
  ) {
    // An account hidden from the member answers like a number the household does not know.
    const byNumber = async (number: string) => {
      const found = await q.query<{ id: number }>(
        'SELECT id FROM broker_accounts WHERE household_id = $1 AND broker = $2 AND number = $3 ORDER BY id',
        [m.householdId, broker, number],
      );
      return (
        found.find((f) => scope.allows('broker', f.id, 'write')) ??
        found.find((f) => scope.level('broker', f.id) !== 'hidden')
      );
    };
    let number = parsed.account ?? `plik-${kind}`;
    let found = await byNumber(number);
    if (!parsed.account && !(found && scope.allows('broker', found.id, 'write'))) {
      number = `plik-${kind}-${m.id}`;
      found = await byNumber(number);
    }
    if (found && !scope.allows('broker', found.id, 'write')) {
      throw new ForbiddenException('Ten rachunek prowadzi inna osoba w domu. Plik może wgrać tylko ona.');
    }
    if (found) {
      const [account] = await q.query<{ id: number; name: string; currency: string }>(
        `UPDATE broker_accounts SET wrapper = CASE WHEN $3 THEN $2 ELSE wrapper END WHERE id = $1
         RETURNING id, name, currency`,
        [found.id, kind, kindKnown],
      );
      return account;
    }
    const name = `${broker === 'other' ? 'Rachunek z pliku' : brokerOf(broker).name}${
      kind === 'regular' ? '' : ` ${ACCOUNT_TYPE_NAMES[kind]}`
    }${parsed.currency === 'PLN' ? '' : ` ${parsed.currency}`}`;
    const [account] = await q.query<{ id: number; name: string; currency: string }>(
      `INSERT INTO broker_accounts (household_id, user_id, broker, number, name, currency, wrapper)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id, name, currency`,
      [m.householdId, m.id, broker, number, name, parsed.currency, kind],
    );
    return account;
  }

  /** An account the person picked for a file without an account number. */
  private async chosenAccount(q: Queryable, scope: Scope, id: number, wrapper?: AccountType) {
    scope.need('broker', id, 'write');
    const [account] = await q.query<{ id: number; name: string; currency: string }>(
      `UPDATE broker_accounts SET wrapper = coalesce($2, wrapper) WHERE id = $1 RETURNING id, name, currency`,
      [id, wrapper ?? null],
    );
    return account;
  }

  private async insertOps(
    q: Queryable,
    accountId: number,
    importId: number,
    ops: ParsedOp[],
    source: 'file' | 'mail',
    adapter: string,
  ): Promise<string[]> {
    const withSymbol = ops.filter((o) => o.symbol).map((o) => ({ symbol: o.symbol!, name: o.name }));
    const ids = await upsertInstruments(q, withSymbol);
    const rows = ops.map((o) => ({ ...o, instrument: o.symbol ? ids.get(cleanSymbol(o.symbol)) : null }));
    const added = await q.query<{ type: string }>(
      `INSERT INTO broker_ops (account_id, import_id, source, adapter, instrument_id, external_id, type, raw_type,
                               time, quantity, price, amount, comment, currency, fx_rate, fx_source)
       SELECT $1, $2, $4, $5, x.instrument, x."externalId", x.type, x."rawType",
              x.time, x.quantity, x.price, x.amount, x.comment, coalesce(x."priceCurrency", i.currency), r.rate,
              CASE WHEN r.rate IS NULL THEN 'nbp' ELSE 'account' END
       FROM jsonb_to_recordset($3::jsonb) AS x(instrument bigint, "externalId" text, type text, "rawType" text,
              time timestamp, quantity numeric, price numeric, "priceCurrency" text, amount numeric, comment text)
       LEFT JOIN instruments i ON i.id = x.instrument
       CROSS JOIN LATERAL (SELECT CASE WHEN x.type IN ('buy', 'sell') AND x.quantity > 0 AND x.price > 0
              AND x.amount <> 0 THEN abs(x.amount) / (x.quantity * x.price) END AS rate) r
       ON CONFLICT DO NOTHING RETURNING type`,
      [accountId, importId, JSON.stringify(rows), source, adapter],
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

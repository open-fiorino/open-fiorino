import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { restoreBalance } from '../bank/balance.js';
import { detectTransfers } from '../bank/transfers.js';
import { Access, type Member } from '../common/access.js';
import { Lists, type ListQuery, type ListSpec } from '../common/list.js';
import { Db, type Queryable } from '../db/db.service.js';
import { PriceSync } from '../prices/price-sync.service.js';
import { cleanSymbol } from '../prices/symbols.js';
import { readSheets } from './sheets.js';
import { parseXtb, type ParsedOp, type XtbFile, XtbFormatError } from './xtb/xtb-parser.js';

export const IMPORTS: ListSpec = {
  select: `i.id, i.kind, i.filename, i.rows_new AS "rowsNew", i.rows_dup AS "rowsDup",
           i.date_from AS "dateFrom", i.date_to AS "dateTo", i.warnings, i.created_at AS "createdAt"`,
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

export type Wrapper = 'regular' | 'ike' | 'ikze';
const WRAPPER_NAME: Record<Wrapper, string> = { regular: 'XTB', ike: 'XTB IKE', ikze: 'XTB IKZE' };

export interface ImportResult {
  id: number;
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
  const rows = await q.query<{ id: number; symbol: string }>(
    `INSERT INTO instruments AS i (symbol, name)
     SELECT s, coalesce(n, s) FROM unnest($1::text[], $2::text[]) AS t(s, n)
     ON CONFLICT (symbol) DO UPDATE SET name = CASE WHEN i.name = i.symbol THEN excluded.name ELSE i.name END
     RETURNING id, symbol`,
    [symbols, symbols.map((s) => names.get(s))],
  );
  return new Map(rows.map((r) => [r.symbol, r.id]));
}

@Injectable()
export class ImportsService {
  constructor(
    private readonly db: Db,
    private readonly lists: Lists,
    private readonly sync: PriceSync,
    private readonly access: Access,
  ) {}

  list(m: Member, query: ListQuery) {
    return this.lists.page(IMPORTS, m, query);
  }

  /** Takes back one upload together with every operation it brought. */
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

  async importXtb(
    m: Member,
    file: { name: string; data: Uint8Array },
    wrapper?: Wrapper,
  ): Promise<ImportResult> {
    let parsed;
    try {
      parsed = parseXtb(readSheets(file.data), file.name);
    } catch (e) {
      throw new BadRequestException(
        e instanceof XtbFormatError
          ? e.message
          : 'Nie mogę odczytać tego pliku. Wgraj eksport z xStation (.xlsx lub .csv).',
      );
    }
    return this.importParsed(m, file.name, parsed, wrapper, 'xtb');
  }

  /**
   * Saves operations already read from a file or a mail. `mail` ones never replace typed-in trades;
   * an XTB history file replaces them later anyway.
   */
  async importParsed(
    m: Member,
    filename: string,
    parsed: XtbFile,
    wrapper: Wrapper | undefined,
    source: 'xtb' | 'mail',
  ): Promise<ImportResult> {
    const kind = wrapper ?? parsed.wrapper ?? 'regular';
    const warnings = [...parsed.warnings];

    const scope = await this.access.scope(m);
    const result = await this.db.tx(async (q) => {
      const byNumber = async (number: string) =>
        (
          await q.query<{ id: number }>(
            `SELECT id FROM broker_accounts WHERE household_id = $1 AND broker = 'XTB' AND number = $2`,
            [m.householdId, number],
          )
        )[0];
      let number = parsed.account ?? `plik-${kind}`;
      let found = await byNumber(number);
      // A file without a number goes to the person's own fallback account; `plik-<kind>` predates households.
      if (!parsed.account && !(found && scope.allows('broker', found.id, 'write'))) {
        number = `plik-${kind}-${m.id}`;
        found = await byNumber(number);
      }
      if (found && !scope.allows('broker', found.id, 'write')) {
        throw new ForbiddenException('Ten rachunek prowadzi inna osoba w domu. Plik może wgrać tylko ona.');
      }
      const [account] = await q.query<{ id: number; name: string; currency: string }>(
        `INSERT INTO broker_accounts AS a (household_id, user_id, number, name, currency, wrapper)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (household_id, broker, number) DO UPDATE SET
           wrapper = CASE WHEN $7 THEN excluded.wrapper ELSE a.wrapper END
         RETURNING id, name, currency`,
        [
          m.householdId,
          m.id,
          number,
          WRAPPER_NAME[kind],
          parsed.currency,
          kind,
          wrapper !== undefined || parsed.wrapper !== null,
        ],
      );
      if (account.currency !== parsed.currency && !parsed.currencyGuessed) {
        warnings.push(
          `Rachunek ma walutę ${account.currency}, a plik podaje ${parsed.currency}. Sprawdź ją przy rachunku.`,
        );
      }
      const dates = parsed.ops.map((o) => o.time.slice(0, 10));
      const [imp] = await q.query<{ id: number }>(
        `INSERT INTO imports (household_id, user_id, broker_account_id, kind, filename, date_from, date_to)
         VALUES ($1, $2, $3, 'xtb', $4, $5, $6) RETURNING id`,
        [m.householdId, m.id, account.id, filename.slice(0, 200), dates[0], dates.at(-1)],
      );
      const added = await this.insertOps(q, account.id, imp.id, parsed.ops, source);
      const replacedManual = source === 'xtb' ? await this.dropManualTwins(q, account.id, imp.id) : 0;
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

  private async insertOps(
    q: Queryable,
    accountId: number,
    importId: number,
    ops: ParsedOp[],
    source: 'xtb' | 'mail',
  ): Promise<string[]> {
    const withSymbol = ops.filter((o) => o.symbol).map((o) => ({ symbol: o.symbol!, name: o.name }));
    const ids = await upsertInstruments(q, withSymbol);
    const rows = ops.map((o) => ({ ...o, instrument: o.symbol ? ids.get(cleanSymbol(o.symbol)) : null }));
    const added = await q.query<{ type: string }>(
      `INSERT INTO broker_ops (account_id, import_id, source, instrument_id, external_id, type, raw_type,
                               time, quantity, price, amount, comment, currency, fx_rate, fx_source)
       SELECT $1, $2, $4, x.instrument, x."externalId", x.type, x."rawType",
              x.time, x.quantity, x.price, x.amount, x.comment, i.currency, r.rate,
              CASE WHEN r.rate IS NULL THEN 'nbp' ELSE 'account' END
       FROM jsonb_to_recordset($3::jsonb) AS x(instrument bigint, "externalId" text, type text, "rawType" text,
              time timestamp, quantity numeric, price numeric, amount numeric, comment text)
       LEFT JOIN instruments i ON i.id = x.instrument
       CROSS JOIN LATERAL (SELECT CASE WHEN x.type IN ('buy', 'sell') AND x.quantity > 0 AND x.price > 0
              AND x.amount <> 0 THEN abs(x.amount) / (x.quantity * x.price) END AS rate) r
       ON CONFLICT DO NOTHING RETURNING type`,
      [accountId, importId, JSON.stringify(rows), source],
    );
    return added.map((r) => r.type);
  }

  /** The file is the better source: trades typed in earlier for the same day and size give way to it. */
  private async dropManualTwins(q: Queryable, accountId: number, importId: number): Promise<number> {
    const rows = await q.query(
      `WITH file AS (
         SELECT instrument_id, type, time::date AS d, sum(quantity) AS qty, sum(amount) AS amt FROM broker_ops
         WHERE account_id = $1 AND source = 'xtb' GROUP BY 1, 2, 3
         HAVING bool_or(import_id = $2)
       ), typed AS (
         SELECT instrument_id, type, time::date AS d, sum(quantity) AS qty, sum(amount) AS amt FROM broker_ops
         WHERE account_id = $1 AND source <> 'xtb' GROUP BY 1, 2, 3
       ), twins AS (
         SELECT t.* FROM typed t JOIN file f USING (type, d)
         WHERE t.instrument_id IS NOT DISTINCT FROM f.instrument_id
           AND CASE WHEN t.qty IS NULL THEN abs(t.amt - f.amt) < 0.02 ELSE abs(t.qty - f.qty) <= 0.0001 * f.qty END
       )
       DELETE FROM broker_ops o USING twins t
       WHERE o.account_id = $1 AND o.source <> 'xtb' AND o.type = t.type AND o.time::date = t.d
         AND o.instrument_id IS NOT DISTINCT FROM t.instrument_id
       RETURNING o.id`,
      [accountId, importId],
    );
    return rows.length;
  }
}

import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Member, requireWrite } from '../common/access.js';
import { Db, type Queryable } from '../db/db.service.js';
import { upsertInstruments } from '../imports/imports.service.js';
import { PriceSync } from '../prices/price-sync.service.js';
import { PriceSource } from '../prices/sources.js';
import { cleanSymbol, marketCurrency, toYahoo } from '../prices/symbols.js';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Podaj datę jako RRRR-MM-DD')
  .refine(
    (d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d),
    'Nie ma takiego dnia',
  )
  .refine(
    (d) => d >= '1991-04-16' && d <= new Date().toISOString().slice(0, 10),
    'Data musi być z przeszłości',
  );

export const TradeInput = z.object({
  type: z
    .enum(['buy', 'sell', 'dividend', 'tax', 'fee', 'interest', 'deposit', 'withdrawal'])
    .describe(
      'buy/sell of shares, dividend, tax (withheld from a dividend), fee, interest, deposit, withdrawal',
    ),
  date: day.describe('Day of the operation, YYYY-MM-DD'),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Podaj godzinę jako GG:MM')
    .optional()
    .describe('Time HH:MM if known'),
  symbol: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .optional()
    .describe(
      'XTB symbol with the market suffix, e.g. CDR.PL, AAPL.US, VWCE.DE. Needed for shares and dividends',
    ),
  quantity: z.number().positive('Liczba sztuk musi być większa od zera').max(1e12).optional(),
  price: z
    .number()
    .positive('Cena musi być większa od zera')
    .max(1e12)
    .optional()
    .describe('Price of one share in its quote currency'),
  amount: z
    .number()
    .positive('Kwota musi być większa od zera')
    .max(1e12)
    .optional()
    .describe(
      'Total in the account currency, always positive. When left out for buy/sell it is quantity x price at the NBP rate',
    ),
  comment: z.string().max(300).optional(),
});
export type TradeInput = z.infer<typeof TradeInput>;

export interface TradeOutcome {
  index: number;
  status: 'added' | 'ready' | 'duplicate' | 'error';
  id?: number;
  amount?: number;
  currency?: string;
  message?: string;
}

const NEEDS_SYMBOL = new Set(['buy', 'sell', 'dividend', 'tax']);
const OUTGOING = new Set(['buy', 'tax', 'fee', 'withdrawal']);

@Injectable()
export class TradesService {
  constructor(
    private readonly db: Db,
    private readonly sync: PriceSync,
    private readonly source: PriceSource,
    private readonly access: Access,
  ) {}

  search(query: string) {
    return this.source.search(query);
  }

  createAccount(m: Member, name: string, wrapper: string, currency: string) {
    return this.insertAccount(this.db, m, { name, wrapper, currency });
  }

  /**
   * Adds operations typed in or read by an agent. Nothing is saved when any row is wrong, so a batch can
   * be corrected and sent again. A row already present that day is skipped unless `allowDuplicates`.
   */
  async add(
    m: Member,
    target: number | { name: string; wrapper: string; currency: string },
    items: TradeInput[],
    opts: { source: 'manual' | 'mcp'; dryRun?: boolean; allowDuplicates?: boolean },
  ): Promise<{ saved: boolean; rows: TradeOutcome[] }> {
    if (typeof target === 'number') (await this.access.scope(m)).need('broker', target, 'write');
    else requireWrite(m);
    const account =
      typeof target === 'object'
        ? { id: 0, currency: target.currency }
        : (await this.db.one<{ id: number; currency: string }>(
            'SELECT id, currency FROM broker_accounts WHERE id = $1',
            [target],
          ))!;

    const known = await this.checkSymbols([
      ...new Set(items.flatMap((i) => (i.symbol ? [cleanSymbol(i.symbol)] : []))),
    ]);
    const rows: TradeOutcome[] = [];
    const amounts: number[] = [];
    for (const [index, item] of items.entries()) {
      try {
        const amount = await this.amountOf(item, account.currency, known);
        amounts[index] = OUTGOING.has(item.type) ? -amount : amount;
        const dup = !opts.allowDuplicates && (await this.isDuplicate(account.id, item, amounts[index]));
        rows.push({
          index,
          status: dup ? 'duplicate' : 'ready',
          amount,
          currency: account.currency,
          ...(dup && { message: 'Taka operacja z tego dnia już jest na rachunku.' }),
        });
      } catch (e) {
        rows.push({ index, status: 'error', message: (e as Error).message });
      }
    }
    if (opts.dryRun || rows.some((r) => r.status === 'error')) return { saved: false, rows };

    await this.db.tx(async (q) => {
      if (typeof target === 'object') account.id = (await this.insertAccount(q, m, target)).id;
      const ready = rows.filter((r) => r.status === 'ready');
      const ids = await upsertInstruments(
        q,
        ready.flatMap((r) => (items[r.index].symbol ? [{ symbol: items[r.index].symbol! }] : [])),
      );
      for (const r of ready) {
        const i = items[r.index];
        const [row] = await q.query<{ id: number }>(
          `INSERT INTO broker_ops (account_id, instrument_id, source, external_id, type, time, quantity, price, amount, comment)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
          [
            account.id,
            i.symbol ? ids.get(cleanSymbol(i.symbol)) : null,
            opts.source,
            randomUUID(),
            i.type,
            `${i.date}T${i.time ?? '12:00'}`,
            i.quantity ?? null,
            i.price ?? null,
            amounts[r.index],
            i.comment ?? '',
          ],
        );
        r.id = row.id;
        r.status = 'added';
      }
    });
    void this.sync.run();
    return { saved: true, rows };
  }

  async remove(m: Member, id: number): Promise<void> {
    const op = await this.db.one<{ source: string; accountId: number }>(
      'SELECT source, account_id AS "accountId" FROM broker_ops WHERE id = $1',
      [id],
    );
    (await this.access.scope(m)).needRow('broker', op?.accountId, 'write', 'Nie ma takiej operacji.');
    if (op!.source === 'xtb') {
      throw new BadRequestException('Ta operacja pochodzi z pliku XTB. Aby ją usunąć, cofnij wgranie pliku.');
    }
    await this.db.query('DELETE FROM broker_ops WHERE id = $1', [id]);
  }

  private async insertAccount(
    q: Queryable,
    m: Member,
    a: { name: string; wrapper: string; currency: string },
  ) {
    const [row] = await q.query<{ id: number; name: string; wrapper: string; currency: string }>(
      `INSERT INTO broker_accounts (household_id, user_id, broker, number, name, wrapper, currency)
       VALUES ($1, $2, 'manual', $3, $4, $5, $6) RETURNING id, name, wrapper, currency`,
      [m.householdId, m.id, randomUUID(), a.name, a.wrapper, a.currency],
    );
    return row;
  }

  /** symbol -> quote currency; null when the currency is not certain. Missing entry: unknown symbol. */
  private async checkSymbols(symbols: string[]): Promise<Map<string, string | null>> {
    const rows = await this.db.query<{ symbol: string; currency: string | null }>(
      'SELECT symbol, currency FROM instruments WHERE symbol = ANY($1)',
      [symbols],
    );
    const out = new Map(rows.map((r) => [r.symbol, r.currency ?? marketCurrency(r.symbol)]));
    for (const s of symbols) if (!out.has(s) && toYahoo(s)) out.set(s, marketCurrency(s));
    return out;
  }

  private async amountOf(
    i: TradeInput,
    currency: string,
    known: Map<string, string | null>,
  ): Promise<number> {
    if (NEEDS_SYMBOL.has(i.type)) {
      if (!i.symbol) throw new Error('Podaj symbol waloru, na przykład CDR.PL.');
      if (!known.has(cleanSymbol(i.symbol))) {
        throw new Error(
          `Nie znam rynku w symbolu „${i.symbol}”. Dodaj końcówkę rynku, na przykład .PL, .US albo .DE.`,
        );
      }
    }
    const trade = i.type === 'buy' || i.type === 'sell';
    if (trade && (!i.quantity || !i.price)) throw new Error('Podaj liczbę sztuk i cenę jednej sztuki.');
    if (i.amount) return Math.round(i.amount * 100) / 100;
    if (!trade) throw new Error('Podaj kwotę.');
    const quote = known.get(cleanSymbol(i.symbol!));
    if (!quote || !/^[A-Z]{3}$/.test(quote)) {
      throw new Error('Na tym rynku waluta notowań bywa różna. Podaj łączną kwotę w walucie rachunku.');
    }
    const value = i.quantity! * i.price!;
    if (quote === currency) return Math.round(value * 100) / 100;
    const rate = (await this.sync.rateOn(quote, i.date)) / (await this.sync.rateOn(currency, i.date));
    return Math.round(value * rate * 100) / 100;
  }

  private async isDuplicate(accountId: number, i: TradeInput, amount: number): Promise<boolean> {
    const rows = await this.db.query<{ quantity: number | null; amount: number }>(
      `SELECT o.quantity, o.amount FROM broker_ops o LEFT JOIN instruments n ON n.id = o.instrument_id
       WHERE o.account_id = $1 AND o.type = $2 AND o.time::date = $3 AND n.symbol IS NOT DISTINCT FROM $4`,
      [accountId, i.type, i.date, i.symbol ? cleanSymbol(i.symbol) : null],
    );
    const of = (r: { quantity: number | null; amount: number }) =>
      i.quantity ? (r.quantity ?? 0) : r.amount;
    const mine = i.quantity ?? amount;
    const same = (x: number) => Math.abs(x - mine) <= Math.max(Math.abs(mine) * 1e-4, 1e-6);
    // An order filled in parts is many rows in the file but one line on a screenshot.
    return rows.length > 0 && (rows.some((r) => same(of(r))) || same(rows.reduce((s, r) => s + of(r), 0)));
  }
}

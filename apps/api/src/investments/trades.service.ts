import { randomUUID } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Member, Writes } from '../common/access.js';
import { Db, type Queryable } from '../db/db.service.js';
import { upsertInstruments } from '../imports/imports.service.js';
import { majorOf } from '../prices/currency.js';
import { PriceSync } from '../prices/price-sync.service.js';
import { PriceSource } from '../prices/source.js';
import { cleanSymbol, isKnownMarket, marketCurrency } from '../prices/symbols.js';
import type { AccountType, BrokerId } from './brokers.js';
import { BondRates } from './bond-rates.service.js';
import { BOND_NOMINAL, bondSeries, bondSymbol, parseBondSymbol } from './bonds.js';
import { type FxSource, rateOf } from './engine.js';
import { today } from '../common/dates.js';
import { round2 } from '../common/money.js';
import { problem, tr, says } from '../i18n/texts.js';

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, says('common.dateFormat'))
  .refine(
    (d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d),
    says('investments.noSuchDay'),
  )
  .refine((d) => d >= '1991-04-16' && d <= today(), says('investments.dateInPast'));

export const TradeInput = z.object({
  type: z
    .enum(['buy', 'sell', 'dividend', 'tax', 'fee', 'interest', 'deposit', 'withdrawal', 'value'])
    .describe(
      'buy/sell of shares, dividend, tax (withheld from a dividend), fee, interest, deposit, withdrawal; value: the whole account was worth `amount` that day (e.g. a PPK statement without transactions)',
    ),
  date: day.describe('Day of the operation, YYYY-MM-DD'),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, says('investments.timeFormat'))
    .optional()
    .describe('Time HH:MM if known'),
  symbol: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .optional()
    .describe(
      'Symbol with the market suffix, e.g. CDR.PL, AAPL.US, VWCE.DE, whatever the broker calls it. Needed for shares and dividends. A treasury bond purchase gives the series, e.g. EDO0534 (price defaults to 100); a bond sale gives the series with its day of purchase, e.g. EDO0534@2024-05-15',
    ),
  quantity: z.number().positive(says('investments.quantityAboveZero')).max(1e12).optional(),
  price: z
    .number()
    .positive(says('investments.priceAboveZero'))
    .max(1e12)
    .optional()
    .describe('Price of one share in its quote currency'),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, says('investments.giveCurrency'))
    .optional()
    .describe('Currency of the price and of fxRate, e.g. USD. Left out: the quote currency of the market'),
  fxRate: z
    .number()
    .positive(says('investments.rateAboveZero'))
    .max(1e6)
    .optional()
    .describe(
      'Account currency for 1 unit of the price currency at the moment of the trade, e.g. 3.95 PLN for 1 USD. Left out: implied by amount, without amount the NBP rate of the day',
    ),
  exDate: day
    .optional()
    .describe(
      'Of a dividend: the first day without the right to it, when known; a broker file then replaces the row',
    ),
  amount: z
    .number()
    .positive(says('investments.amountAboveZero'))
    .max(1e12)
    .optional()
    .describe(
      'Total in the account currency, always positive. When left out for buy/sell it is quantity x price at the NBP rate',
    ),
  comment: z.string().max(300).optional(),
  payer: z
    .enum(['self', 'employer', 'state'])
    .optional()
    .describe('PPK deposit only: paid by the person (self), the employer or the state'),
});
export type TradeInput = z.infer<typeof TradeInput>;

export interface TradeOutcome {
  index: number;
  status: 'added' | 'ready' | 'duplicate' | 'error';
  id?: number;
  amount?: number;
  currency?: string;
  /** Account currency per one unit of the price currency and where it comes from. */
  fxRate?: number | null;
  fxSource?: FxSource;
  message?: string;
}

interface Priced {
  amount: number;
  priceCurrency: string | null;
  fxRate: number | null;
  fxSource: FxSource;
}

export interface NewAccount {
  name: string;
  broker?: BrokerId;
  /** Only for the broker "other". */
  brokerName?: string | null;
  wrapper?: AccountType;
  currency?: string;
}

const NEEDS_SYMBOL = new Set(['buy', 'sell', 'dividend', 'tax']);

const plDay = (d: string) => `${Number(d.slice(8))}.${d.slice(5, 7)}.${d.slice(0, 4)}`;

/**
 * A purchase of treasury bonds names the series (`EDO0534`); it is saved as that series bought on
 * that day, at the issue price unless another one is given. Anything else passes unchanged.
 */
function asBond(i: TradeInput, accountCurrency: string): TradeInput {
  const series = i.symbol ? bondSeries(i.symbol) : null;
  const held = i.symbol ? parseBondSymbol(i.symbol) : null;
  if (!series && !held) return i;
  if (accountCurrency !== 'PLN') throw new Error(tr('investments.bondsInZloty'));
  if (series) {
    if (i.type !== 'buy') {
      throw new Error(
        tr('investments.bondSaleNeedsDay', { series: series.series, firstDay: series.firstDay }),
      );
    }
    if (i.date < series.firstDay || i.date > series.lastDay) {
      throw new Error(
        tr('investments.bondSaleDates', {
          series: series.series,
          firstDay: plDay(series.firstDay),
          lastDay: plDay(series.lastDay),
        }),
      );
    }
  }
  if (held && i.type === 'buy' && i.date !== held.purchase) {
    throw new Error(tr('investments.bondOtherDay', { symbol: i.symbol, purchase: plDay(held.purchase) }));
  }
  const quantity = i.quantity;
  if ((i.type === 'buy' || i.type === 'sell') && quantity !== undefined && !Number.isInteger(quantity)) {
    throw new Error(tr('investments.bondsWhole'));
  }
  return {
    ...i,
    symbol: series ? bondSymbol(series.series, i.date) : held!.series.series + '@' + held!.purchase,
    price: i.price ?? (i.type === 'buy' ? BOND_NOMINAL : undefined),
    currency: 'PLN',
    fxRate: undefined,
  };
}
const OUTGOING = new Set(['buy', 'tax', 'fee', 'withdrawal']);

@Injectable()
export class TradesService {
  constructor(
    private readonly db: Db,
    private readonly sync: PriceSync,
    private readonly source: PriceSource,
    private readonly bonds: BondRates,
    private readonly access: Access,
  ) {}

  search(query: string) {
    return this.source.search(query);
  }

  @Writes()
  createAccount(m: Member, a: NewAccount) {
    return this.insertAccount(this.db, m, a);
  }

  /**
   * Adds operations typed in or read by an agent. Nothing is saved when any row is wrong, so a batch can
   * be corrected and sent again. A row already present that day is skipped unless `allowDuplicates`.
   */
  @Writes()
  async add(
    m: Member,
    target: number | NewAccount,
    items: TradeInput[],
    opts: { source: 'manual' | 'mcp'; dryRun?: boolean; allowDuplicates?: boolean },
  ): Promise<{ saved: boolean; rows: TradeOutcome[] }> {
    if (typeof target === 'number') (await this.access.scope(m)).need('broker', target, 'write');
    const account =
      typeof target === 'object'
        ? { id: 0, currency: target.currency ?? 'PLN' }
        : await this.db.first<{ id: number; currency: string }>(
            'SELECT id, currency FROM broker_accounts WHERE id = $1',
            [target],
          );

    const prepared = items.map((i) => {
      try {
        return asBond(i, account.currency);
      } catch (e) {
        return e as Error;
      }
    });
    const known = await this.checkSymbols(m, [
      ...new Set(prepared.flatMap((i) => (!(i instanceof Error) && i.symbol ? [cleanSymbol(i.symbol)] : []))),
    ]);
    const rows: TradeOutcome[] = [];
    const priced: Priced[] = [];
    for (const [index, item] of prepared.entries()) {
      try {
        if (item instanceof Error) throw item;
        const p = await this.amountOf(item, account.currency, known);
        priced[index] = { ...p, amount: OUTGOING.has(item.type) ? -p.amount : p.amount };
        const dup = !opts.allowDuplicates && (await this.isDuplicate(account.id, item, priced[index].amount));
        rows.push({
          index,
          status: dup ? 'duplicate' : 'ready',
          amount: p.amount,
          currency: account.currency,
          fxRate: p.fxRate,
          fxSource: p.fxSource,
          ...(dup && { message: tr('investments.duplicate') }),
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
        m.householdId,
        ready.flatMap((r) => {
          const symbol = (prepared[r.index] as TradeInput).symbol;
          return symbol ? [{ symbol }] : [];
        }),
      );
      for (const r of ready) {
        const i = prepared[r.index] as TradeInput;
        const p = priced[r.index];
        const [row] = await q.query<{ id: number }>(
          `INSERT INTO broker_ops (account_id, instrument_id, source, external_id, type, time, quantity, price, amount,
                                   comment, currency, fx_rate, fx_source, payer, ex_date)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
          [
            account.id,
            i.symbol ? ids.get(cleanSymbol(i.symbol)) : null,
            opts.source,
            randomUUID(),
            i.type,
            `${i.date}T${i.time ?? '12:00'}`,
            i.quantity ?? null,
            i.price ?? null,
            p.amount,
            i.comment ?? '',
            p.priceCurrency,
            p.fxRate,
            p.fxSource,
            i.type === 'deposit' ? (i.payer ?? null) : null,
            i.type === 'dividend' ? (i.exDate ?? null) : null,
          ],
        );
        r.id = row.id;
        r.status = 'added';
      }
    });
    void this.sync.run();
    void this.bonds.look();
    return { saved: true, rows };
  }

  @Writes()
  async remove(m: Member, id: number): Promise<void> {
    const op = await this.db.one<{ source: string; accountId: number }>(
      'SELECT source, account_id AS "accountId" FROM broker_ops WHERE id = $1',
      [id],
    );
    (await this.access.scope(m)).needRow('broker', op?.accountId, 'write', tr('investments.noOperation'));
    if (op!.source === 'file') {
      throw new BadRequestException(problem('investments.fromFile'));
    }
    await this.db.query('DELETE FROM broker_ops WHERE id = $1', [id]);
  }

  private async insertAccount(q: Queryable, m: Member, a: NewAccount) {
    const [row] = await q.query<{
      id: number;
      name: string;
      broker: BrokerId;
      wrapper: AccountType;
      currency: string;
    }>(
      `INSERT INTO broker_accounts (household_id, user_id, broker, broker_name, number, name, wrapper, currency)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, name, broker, wrapper, currency`,
      [
        m.householdId,
        m.id,
        a.broker ?? 'other',
        a.broker === 'other' || !a.broker ? a.brokerName?.trim() || null : null,
        randomUUID(),
        a.name,
        a.wrapper ?? 'regular',
        a.currency ?? 'PLN',
      ],
    );
    return row;
  }

  /**
   * symbol -> quote currency; null when the currency is not certain. Missing entry: unknown symbol. It asks only what
   * the person sees at home, so the answer never tells whether a stranger holds the symbol.
   */
  private async checkSymbols(m: Member, symbols: string[]): Promise<Map<string, string | null>> {
    const scope = await this.access.scope(m);
    const rows = await this.db.query<{ symbol: string; currency: string | null }>(
      `SELECT i.symbol, i.currency FROM instruments_of($2) i WHERE i.symbol = ANY($1)
         AND EXISTS (SELECT 1 FROM broker_ops o WHERE o.instrument_id = i.id AND o.account_id = ANY($3::bigint[]))`,
      [symbols, m.householdId, scope.whole.ids('broker', 'full')],
    );
    const out = new Map(rows.map((r) => [r.symbol, r.currency ?? marketCurrency(r.symbol)]));
    for (const s of symbols) if (!out.has(s) && isKnownMarket(s)) out.set(s, marketCurrency(s));
    for (const s of symbols) if (parseBondSymbol(s)) out.set(s, 'PLN');
    return out;
  }

  /** Amount in the account currency and the rate behind it: typed in, implied by the amount, or NBP. */
  private async amountOf(
    i: TradeInput,
    currency: string,
    known: Map<string, string | null>,
  ): Promise<Priced> {
    if (i.type === 'value' && i.symbol) throw new Error(tr('investments.valueWithoutSymbol'));
    if (NEEDS_SYMBOL.has(i.type)) {
      if (!i.symbol) throw new Error(tr('investments.giveSymbol'));
      if (!known.has(cleanSymbol(i.symbol))) {
        throw new Error(tr('investments.unknownMarket', { symbol: i.symbol }));
      }
    }
    const trade = i.type === 'buy' || i.type === 'sell';
    if (trade && (!i.quantity || !i.price)) throw new Error(tr('investments.giveQuantityAndPrice'));
    const listed = i.symbol ? known.get(cleanSymbol(i.symbol)) : null;
    const quote = i.currency ?? (listed && /^[A-Z]{3}$/.test(listed) ? listed : null);
    if (i.fxRate && !quote) throw new Error(tr('investments.giveRateCurrency'));
    if (i.fxRate && quote && majorOf(quote) === currency) {
      throw new Error(tr('investments.sameCurrency', { currency }));
    }
    const typed = i.amount ? round2(i.amount) : null;
    const same = !quote || majorOf(quote) === currency;
    if (!trade) {
      if (!typed) throw new Error(tr('investments.giveAmount'));
      return {
        amount: typed,
        priceCurrency: quote,
        fxRate: i.fxRate ?? (same && quote ? 1 : null),
        fxSource: i.fxRate ? 'entered' : 'nbp',
      };
    }
    if (!quote) {
      if (typed) return { amount: typed, priceCurrency: null, fxRate: null, fxSource: 'nbp' };
      throw new Error(tr('investments.quoteCurrencyVaries'));
    }
    const nbp = same
      ? 1
      : (await this.sync.rateOn(quote, i.date)) / (await this.sync.rateOn(currency, i.date));
    const { rate, source } = rateOf(
      { ...i, amount: typed, fxRate: i.fxRate, fxSource: i.fxRate ? 'entered' : undefined },
      () => nbp,
    );
    return {
      amount: typed ?? round2(i.quantity! * i.price! * rate),
      priceCurrency: quote,
      fxRate: rate,
      fxSource: source,
    };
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

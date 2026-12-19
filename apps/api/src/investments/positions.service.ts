import { Injectable, NotFoundException } from '@nestjs/common';
import { Access, type Member } from '../common/access.js';
import { addDays, DAY_MS, today } from '../common/dates.js';
import { round } from '../common/money.js';
import type { ListQuery } from '../common/list.js';
import { Db } from '../db/db.service.js';
import { majorOf, unitOf } from '../prices/currency.js';
import { type EngineResult, type Lot, quoteOf, rateOf, type Trade } from './engine.js';
import {
  type AccountPick,
  byInstrument,
  type InstrumentRow,
  InvestmentsService,
  OPERATION_COLUMNS,
  OPERATION_TABLES,
} from './investments.service.js';

interface OperationRow {
  id: number;
  time: string;
  date: string;
  type: string;
  rawType: string;
  source: 'file' | 'manual' | 'mcp' | 'mail';
  adapter: string | null;
  quantity: number | null;
  price: number | null;
  amount: number;
  comment: string;
  accountId: number;
  account: string;
  currency: string;
  instrumentId: number | null;
  symbol: string | null;
  name: string | null;
  priceCurrency: string | null;
  fxRate: number | null;
  fxSource: 'entered' | 'account' | 'nbp';
}

type Data = Awaited<ReturnType<InvestmentsService['load']>>;

/** Days of quotes shown before a trade, so the reader sees what led to it. */
const LEAD_DAYS = 45;

const pct = (part: number, whole: number) => (whole > 0 ? round(part / whole, 4) : null);

/** Closes in the major unit of the quote currency. */
const quotes = (i: InstrumentRow, from: string) => {
  const unit = i.currency ? unitOf(i.currency) : 1;
  return i.prices
    .filter((p) => p.date >= from)
    .map((p) => ({ date: p.date, close: round(p.close * unit, 4) }));
};

/** What the sold parts of each purchase brought, over all sales, by the id of the purchase. */
function soldParts(trades: Trade[]) {
  const out = new Map<number, { quantity: number; result: number }>();
  for (const t of trades) {
    for (const lot of t.sold?.lots ?? []) {
      const p = out.get(lot.id) ?? { quantity: 0, result: 0 };
      p.quantity += lot.quantity;
      p.result += t.amount * (lot.quantity / t.quantity) - lot.cost;
      out.set(lot.id, p);
    }
  }
  return out;
}

/** The close look: one share and one operation. */
@Injectable()
export class PositionsService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly investments: InvestmentsService,
  ) {}

  async instrument(m: Member, id: number, chosen: AccountPick = {}) {
    const scope = await this.access.scope(m);
    const accounts = await this.investments.accounts(scope);
    const data = await this.investments.load(this.investments.pick(scope, accounts, chosen), {
      instrumentId: id,
    });
    const i = data.instruments.get(id);
    if (!i) throw new NotFoundException('Nie masz takiego waloru.');
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const quoted = data.run('quote');
    const lotsOf = (r: EngineResult) =>
      r.holdings.flatMap((h) => h.lots.map((l) => ({ ...l, accountId: h.accountId, price: h.price })));
    const inQuote = new Map(lotsOf(quoted).map((l) => [l.id, l]));
    const currency = quoteOf(i);
    const first = data.result.trades[0]?.date ?? today();
    return {
      id,
      symbol: i.symbol,
      name: i.name,
      currency: currency ?? 'PLN',
      prices: quotes(i, addDays(first, -LEAD_DAYS)),
      trades: data.result.trades.map((t) => ({
        id: t.id,
        date: t.date,
        type: t.type,
        quantity: round(t.quantity, 6),
        amount: round(t.amount),
        result: t.result === null ? null : round(t.result),
      })),
      lots: lotsOf(data.result)
        .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
        .map((l) => {
          const q = inQuote.get(l.id)!;
          const value = l.quantity * l.price;
          return {
            id: l.id,
            date: l.date,
            account: names.get(l.accountId)!,
            days: daysSince(l.date),
            quantity: round(l.quantity, 6),
            /** Paid for one share, in the quote currency. */
            price: round(q.cost / q.quantity, 4),
            cost: round(l.cost),
            value: round(value),
            result: round(value - l.cost),
            resultPct: pct(value - l.cost, l.cost),
          };
        }),
    };
  }

  /** The list of operations; trades with their result: a purchase until today, a sale at its day. */
  async operations(m: Member, query: ListQuery) {
    const scope = await this.access.scope(m);
    const page = await this.investments.operations(scope, query);
    const accounts = [
      ...new Set(page.items.filter((o) => o.type === 'buy' || o.type === 'sell').map((o) => o.accountId)),
    ];
    const results = new Map<number, { result: number; pct: number | null }>();
    if (accounts.length) {
      const { result } = await this.investments.load(accounts, {});
      const left = new Map(
        result.holdings.flatMap((h) => h.lots.map((l) => [l.id, l.quantity * h.price - l.cost] as const)),
      );
      const sold = soldParts(result.trades);
      for (const t of result.trades) {
        const made = t.result ?? (left.get(t.id) ?? 0) + (sold.get(t.id)?.result ?? 0);
        results.set(t.id, { result: round(made), pct: pct(made, t.sold?.cost ?? t.amount) });
      }
    }
    return { ...page, items: page.items.map((o) => ({ ...o, outcome: results.get(o.id) ?? null })) };
  }

  /** Any operation of an account seen in full, also outside the "whose" view picked now. */
  async operation(m: Member, id: number) {
    const scope = await this.access.scope(m);
    const op = await this.db.one<OperationRow>(
      `SELECT ${OPERATION_COLUMNS}, o.time::date::text AS date, o.currency AS "priceCurrency",
              o.fx_rate AS "fxRate", o.fx_source AS "fxSource"
       FROM ${OPERATION_TABLES} WHERE o.id = $1 AND o.account_id = ANY($2::bigint[])`,
      [id, scope.whole.ids('broker', 'full')],
    );
    if (!op) throw new NotFoundException('Nie ma takiej operacji.');
    const data = await this.investments.load(
      [op.accountId],
      op.instrumentId === null ? { instrumentId: 0 } : { instrumentId: op.instrumentId },
    );
    const i = op.instrumentId === null ? undefined : data.instruments.get(op.instrumentId);
    const trade = data.result.trades.find((t) => t.id === id);
    const { priceCurrency: _, fxRate: __, fxSource: ___, rawType: ____, ...shown } = op;
    return {
      ...shown,
      canChange: op.source !== 'file' && scope.whole.allows('broker', op.accountId, 'write'),
      /** Of the price of one share. */
      priceCurrency: majorOf(op.priceCurrency ?? i?.currency ?? op.currency),
      price:
        op.price === null
          ? null
          : round(op.price * unitOf(op.priceCurrency ?? i?.currency ?? op.currency), 6),
      /** Paid or received for one of today's shares, in the currency of the quotes. */
      quotePrice: this.quotePrice(data, trade),
      quoteCurrency: (i && quoteOf(i)) ?? 'PLN',
      amountPln: round(
        trade ? Math.sign(op.amount) * trade.amount : op.amount * data.fx(op.currency, op.date),
      ),
      rate: this.rate(op, i, data),
      days: daysSince(op.date),
      prices: i && trade ? quotes(i, addDays(op.date, -LEAD_DAYS)) : [],
      purchase: trade?.type === 'buy' ? this.purchase(data, trade) : null,
      sale: trade?.type === 'sell' ? this.sale(data, trade) : null,
      payout: op.type === 'dividend' ? this.payout(op, data) : null,
    };
  }

  private quotePrice(data: Data, trade: Trade | undefined) {
    const t = trade && data.run('quote').trades.find((x) => x.id === trade.id);
    return t ? round(t.amount / t.quantity, 4) : null;
  }

  /** Account currency per unit of the price currency, when they differ. */
  private rate(op: OperationRow, i: InstrumentRow | undefined, data: Data) {
    if (op.type !== 'buy' && op.type !== 'sell') return null;
    const priced = op.priceCurrency ?? i?.currency ?? op.currency;
    if (majorOf(priced) === majorOf(op.currency)) return null;
    const { rate, source } = rateOf(op, () => data.fx(priced, op.date) / data.fx(op.currency, op.date));
    return { rate: round(rate / unitOf(priced), 4), source, from: majorOf(priced), to: op.currency };
  }

  /** What the bought shares are worth now; the sold part counts with what it was sold for. */
  private purchase(data: Data, trade: Trade) {
    const held = byInstrument(data.result.holdings).get(trade.instrumentId)!;
    const left = held.lots.find((l) => l.id === trade.id);
    const sold = soldParts(data.result.trades).get(trade.id) ?? { quantity: 0, result: 0 };
    const quantity = left?.quantity ?? 0;
    const value = quantity * held.price;
    const result = value - (left?.cost ?? 0) + sold.result;
    const q = byInstrument(data.run('quote').holdings).get(trade.instrumentId)!;
    return {
      quantity: round(quantity, 6),
      sold: round(sold.quantity, 6),
      price: round(q.price, 4),
      priceDate: held.priceDate,
      value: round(value),
      soldResult: round(sold.result),
      result: round(result),
      resultPct: pct(result, trade.amount),
    };
  }

  /** What the sold shares had cost, from which purchases they came and what they would be worth now. */
  private sale(data: Data, trade: Trade) {
    const now = byInstrument(data.result.holdings).get(trade.instrumentId)!;
    const { cost, lots } = trade.sold!;
    const kept = trade.quantity * now.price;
    return {
      cost: round(cost),
      result: round(trade.result!),
      resultPct: pct(trade.result!, cost),
      now: round(kept),
      nowDate: now.priceDate,
      /** Above zero: the price rose after the sale. */
      difference: round(kept - trade.amount),
      lots: lots.map((l: Lot) => ({
        id: l.id,
        date: l.date,
        quantity: round(l.quantity, 6),
        cost: round(l.cost),
        result: round(trade.amount * (l.quantity / trade.quantity) - l.cost),
      })),
    };
  }

  /** Tax taken on the day of the payout, shared like on the list of dividends; all payouts so far. */
  private payout(op: OperationRow, data: Data) {
    const same = data.ops.filter((o) => o.instrumentId === op.instrumentId);
    const sum = (type: string) =>
      same.filter((o) => o.type === type && o.date === op.date).reduce((s, o) => s + o.amount, 0);
    const day = sum('dividend');
    const tax = day ? (-sum('tax') * op.amount) / day : 0;
    const all = same.filter((o) => o.type === 'dividend');
    return {
      tax: round(tax),
      net: round(op.amount - tax),
      count: all.length,
      total: round(all.reduce((s, o) => s + o.amount * data.fx(o.currency, o.date), 0)),
    };
  }
}

const daysSince = (date: string) =>
  Math.max(0, Math.round((Date.parse(today()) - Date.parse(date)) / DAY_MS));

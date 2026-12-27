import { LEAD_DAYS } from '../prices/price-sync.service.js';
import { Injectable, NotFoundException } from '@nestjs/common';
import { Access, type Member, type Scope } from '../common/access.js';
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
  type Money,
  OPERATION_COLUMNS,
  type Made,
  OPERATION_TABLES,
  type OpType,
} from './investments.service.js';
import { payouts } from './payouts.js';
import { problem } from '../i18n/texts.js';

interface OperationRow {
  id: number;
  time: string;
  date: string;
  type: OpType;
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
  redemption: boolean;
}

/** What the numbers of an operation in a list are made of. */
type ListedOperation = Pick<
  OperationRow,
  'time' | 'price' | 'amount' | 'currency' | 'instrumentId' | 'priceCurrency'
>;

type Data = Awaited<ReturnType<InvestmentsService['load']>>;

const pct = (part: number, whole: number) => (whole > 0 ? round(part / whole, 4) : null);

/** What the reader sees: every amount of one share in the picked currency, or in its own. */
function viewOf(data: Data, i: InstrumentRow | undefined, money?: Money) {
  const own = money === 'original' && i ? quoteOf(i) : null;
  return {
    result: own ? data.run('quote') : data.result,
    currency: own ?? data.currency,
    /** Closes in the same currency. */
    prices: (from: string) =>
      !i?.currency
        ? []
        : i.prices
            .filter((p) => p.date >= from)
            .map((p) => ({
              date: p.date,
              close: round(p.close * (own ? unitOf(i.currency!) : data.fx(i.currency!, p.date)), 4),
            })),
  };
}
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

/** Result of every trade: a purchase until today, a sale at its day. */
function outcomes(r: EngineResult) {
  const out = new Map<number, { result: number; pct: number | null }>();
  const left = new Map(
    r.holdings.flatMap((h) => h.lots.map((l) => [l.id, l.quantity * h.price - l.cost] as const)),
  );
  const sold = soldParts(r.trades);
  for (const t of r.trades) {
    const made = t.result ?? (left.get(t.id) ?? 0) + (sold.get(t.id)?.result ?? 0);
    out.set(t.id, { result: round(made), pct: pct(made, t.sold?.cost ?? t.amount) });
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
      money: chosen.money,
    });
    const i = data.instruments.get(id);
    if (!i) throw new NotFoundException(problem('investments.noAsset'));
    const names = new Map(accounts.map((a) => [a.id, a.name]));
    const { result, currency, prices } = viewOf(data, i, chosen.money);
    const first = data.result.trades[0]?.date ?? today();
    return {
      id,
      symbol: i.symbol,
      name: i.name,
      currency,
      prices: prices(addDays(first, -LEAD_DAYS)),
      trades: result.trades.map((t) => ({
        id: t.id,
        date: t.date,
        type: t.type,
        quantity: round(t.quantity, 6),
        amount: round(t.amount),
        result: t.result === null ? null : round(t.result),
      })),
      lots: result.holdings
        .flatMap((h) => h.lots.map((l) => ({ ...l, accountId: h.accountId, price: h.price })))
        .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
        .map((l) => {
          const value = l.quantity * l.price;
          return {
            id: l.id,
            date: l.date,
            account: names.get(l.accountId)!,
            days: daysSince(l.date),
            quantity: round(l.quantity, 6),
            /** Paid for one share. */
            price: round(l.cost / l.quantity, 4),
            cost: round(l.cost),
            value: round(value),
            result: round(value - l.cost),
            resultPct: pct(value - l.cost, l.cost),
          };
        }),
    };
  }

  /** The list of operations, each with its amounts in the picked currency and trades with their result. */
  async operations(m: Member, query: ListQuery) {
    const scope = await this.access.scope(m);
    const money = query.filters.money as Money | undefined;
    const page = await this.investments.operations(scope, query, await this.madeFor(scope, query));
    if (!page.items.length) return { ...page, items: [], totals: null };
    const all = await this.investments.listed(scope, query);
    const data = await this.investments.load([...new Set(all.map((o) => o.accountId))], { money });
    const inPicked = outcomes(data.result);
    const inOwn = money === 'original' ? outcomes(data.run('quote')) : null;
    const sum = (of: (o: (typeof all)[number]) => number) => round(all.reduce((s, o) => s + of(o), 0));
    return {
      ...page,
      /** Of everything the filters let through, not only this page, in one currency. */
      totals: {
        currency: data.currency,
        amount: sum((o) => o.amount * data.fx(o.currency, o.date)),
        result: sum((o) => inPicked.get(o.id)?.result ?? 0),
      },
      items: page.items.map((o) => {
        const i = o.instrumentId === null ? undefined : data.instruments.get(o.instrumentId);
        const own = inOwn && i ? quoteOf(i) : null;
        const made = (own ? inOwn! : inPicked).get(o.id);
        return {
          ...o,
          shown: this.amounts(o, i, data, money),
          outcome: made ? { ...made, currency: own ?? data.currency } : null,
        };
      }),
    };
  }

  /** Results of every trade, only when the list is sorted by them; in zloty, so all of them compare. */
  private async madeFor(scope: Scope, query: ListQuery): Promise<Made[]> {
    if (!/^-?(result|pct)$/.test(query.sort)) return [];
    const { result } = await this.investments.load(scope.ids('broker'), {});
    return [...outcomes(result)].map(([id, made]) => ({ id, ...made }));
  }

  /** Amount and price of one operation: as booked, or both in the picked currency. */
  private amounts(o: ListedOperation, i: InstrumentRow | undefined, data: Data, money?: Money) {
    const day = o.time.slice(0, 10);
    const priced = o.priceCurrency ?? i?.currency ?? o.currency;
    if (!money || money === 'original') {
      return {
        amount: o.amount,
        currency: o.currency,
        price: o.price === null ? null : round(o.price * unitOf(priced), 4),
        priceCurrency: majorOf(priced),
      };
    }
    return {
      amount: round(o.amount * data.fx(o.currency, day)),
      currency: data.currency,
      price: o.price === null ? null : round(o.price * data.fx(priced, day), 4),
      priceCurrency: data.currency,
    };
  }

  /** Any operation of an account seen in full, also outside the "whose" view picked now. */
  async operation(m: Member, id: number, money?: Money) {
    const scope = await this.access.scope(m);
    const { op, data, i, result, currency, prices, trade } = await this.opened(scope, id, money);
    const { priceCurrency: _, fxRate: __, fxSource: ___, rawType: ____, ...shown } = op;
    return {
      ...shown,
      canChange: op.source !== 'file' && scope.whole.allows('broker', op.accountId, 'write'),
      /** A purchase has a card to share. */
      canShare: trade?.type === 'buy',
      shown: this.amounts(op, i, data, money),
      /** Currency of everything below, and what one of today's shares cost or brought. */
      resultCurrency: currency,
      sharePrice: trade ? round(trade.amount / trade.quantity, 4) : null,
      rate: this.rate(op, i, data),
      days: daysSince(op.date),
      prices: trade ? prices(addDays(op.date, -LEAD_DAYS)) : [],
      purchase: trade?.type === 'buy' ? this.purchase(result, trade) : null,
      sale: trade?.type === 'sell' ? this.sale(result, trade) : null,
      payout:
        op.type === 'dividend' || (op.type === 'interest' && op.amount > 0)
          ? this.payout(op, data, money)
          : null,
    };
  }

  /** An operation of an account seen in full, with its share valued on that account. */
  private async opened(scope: Scope, id: number, money?: Money) {
    const op = await this.db.one<OperationRow>(
      `SELECT ${OPERATION_COLUMNS}, o.time::date::text AS date,
              o.fx_rate AS "fxRate", o.fx_source AS "fxSource"
       FROM ${OPERATION_TABLES} WHERE o.id = $1 AND o.account_id = ANY($2::bigint[])`,
      [id, scope.whole.ids('broker', 'full')],
    );
    if (!op) throw new NotFoundException(problem('investments.noOperation'));
    const data = await this.investments.load([op.accountId], { instrumentId: op.instrumentId ?? 0, money });
    const i = op.instrumentId === null ? undefined : data.instruments.get(op.instrumentId);
    const view = viewOf(data, i, money);
    return { op, data, i, ...view, trade: view.result.trades.find((t) => t.id === id) };
  }

  /**
   * One purchase for a picture: the price around it, the price paid and the price now, or on the day of the last
   * sale once all of it is sold. Quantity, value and result come only with `amounts`; no account.
   */
  async purchaseCard(
    m: Member,
    id: number,
    { amounts = false, money }: { amounts?: boolean; money?: Money },
  ) {
    const scope = await this.access.scope(m);
    const { op, result, currency, prices, trade } = await this.opened(scope, id, money);
    // A purchase is always of a share; the symbol is only checked so the card has a name.
    if (trade?.type !== 'buy' || op.symbol === null)
      throw new NotFoundException(problem('investments.noOperation'));
    const bought = this.purchase(result, trade);
    const sales = result.trades.filter((t) => t.sold?.lots.some((l) => l.id === trade.id));
    const last = sales.at(-1);
    const end = bought.quantity > 0 || !last ? null : last.date;
    const paid = trade.amount / trade.quantity;
    const price = end ? last!.amount / last!.quantity : bought.price;
    const line = prices(addDays(op.date, -LEAD_DAYS)).filter((p) => !end || p.date <= end);
    return {
      name: op.name || op.symbol,
      symbol: op.symbol,
      date: op.date,
      /** Day of the last sale, when nothing of the purchase is left. */
      end,
      priceDate: end ?? bought.priceDate,
      currency,
      paid: round(paid, 4),
      price: round(price, 4),
      change: paid > 0 ? round(price / paid - 1, 6) : null,
      prices: line,
      amounts: amounts
        ? {
            quantity: round(trade.quantity, 6),
            value: bought.value,
            result: bought.result,
            resultPct: bought.resultPct,
          }
        : null,
    };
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
  private purchase(r: EngineResult, trade: Trade) {
    const held = byInstrument(r.holdings).get(trade.instrumentId)!;
    const left = held.lots.find((l) => l.id === trade.id);
    const sold = soldParts(r.trades).get(trade.id) ?? { quantity: 0, result: 0 };
    const quantity = left?.quantity ?? 0;
    const value = quantity * held.price;
    const result = value - (left?.cost ?? 0) + sold.result;
    return {
      quantity: round(quantity, 6),
      sold: round(sold.quantity, 6),
      price: round(held.price, 4),
      priceDate: held.priceDate,
      value: round(value),
      soldResult: round(sold.result),
      result: round(result),
      resultPct: pct(result, trade.amount),
    };
  }

  /** What the sold shares had cost, from which purchases they came and what they would be worth now. */
  private sale(r: EngineResult, trade: Trade) {
    const now = byInstrument(r.holdings).get(trade.instrumentId)!;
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

  /** Tax taken on the day of the payout, shared like on the list of payouts; all payouts so far. */
  private payout(op: OperationRow, data: Data, money?: Money) {
    const same = data.ops.filter((o) => o.instrumentId === op.instrumentId);
    const { rows: all } = payouts(same);
    const tax = all.find((p) => p.id === op.id)?.tax ?? 0;
    const rate = !money || money === 'original' ? 1 : data.fx(op.currency, op.date);
    return {
      tax: round(tax * rate),
      net: round((op.amount - tax) * rate),
      count: all.length,
      totalCurrency: data.currency,
      total: round(all.reduce((s, o) => s + o.gross * data.fx(o.currency, o.date), 0)),
    };
  }
}

const daysSince = (date: string) =>
  Math.max(0, Math.round((Date.parse(today()) - Date.parse(date)) / DAY_MS));

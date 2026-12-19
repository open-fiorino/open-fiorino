/** What the accounts paid out (dividends, interest) and what they cost (fees). Pure: no database, no clock. */

export interface CashOp {
  id: number;
  accountId: number;
  instrumentId: number | null;
  type: string;
  date: string;
  /** Account currency, signed. */
  amount: number;
  currency: string;
  /** Bonds paid back: not a trade anyone charged for. */
  redemption?: boolean;
}

export type PayoutKind = 'dividend' | 'interest';

export interface Payout {
  id: number;
  accountId: number;
  instrumentId: number | null;
  kind: PayoutKind;
  date: string;
  currency: string;
  /** Before tax. */
  gross: number;
  tax: number;
}

const isPayout = (o: CashOp) => (o.type === 'dividend' || o.type === 'interest') && o.amount > 0;
const group = (o: CashOp) => `${o.accountId}|${o.instrumentId ?? ''}|${o.date}`;

/**
 * Dividends and interest with the tax taken on the same day for the same security (or for the account's free
 * cash), shared by size when there were several. `loose`: tax with no payout that day.
 */
export function payouts(ops: CashOp[]): { rows: Payout[]; loose: CashOp[] } {
  const paid = ops.filter(isPayout);
  const sums = new Map<string, number>();
  for (const o of paid) sums.set(group(o), (sums.get(group(o)) ?? 0) + o.amount);
  const taxes = new Map<string, number>();
  const loose: CashOp[] = [];
  for (const o of ops) {
    if (o.type !== 'tax') continue;
    if (sums.has(group(o))) taxes.set(group(o), (taxes.get(group(o)) ?? 0) - o.amount);
    else loose.push(o);
  }
  const rows = paid.map((o) => ({
    id: o.id,
    accountId: o.accountId,
    instrumentId: o.instrumentId,
    kind: o.type as PayoutKind,
    date: o.date,
    currency: o.currency,
    gross: o.amount,
    tax: ((taxes.get(group(o)) ?? 0) * o.amount) / sums.get(group(o))!,
  }));
  return { rows, loose };
}

/** Commissions belong to a security, other fees to the account; interest is what a debt on the account cost. */
export type CostKind = 'commission' | 'other' | 'interest';

export interface Cost {
  accountId: number;
  instrumentId: number | null;
  kind: CostKind;
  date: string;
  currency: string;
  /** Positive: paid; a refund is negative. */
  amount: number;
}

export function costs(ops: CashOp[]): Cost[] {
  return ops.flatMap((o) => {
    const kind: CostKind | null =
      o.type === 'fee'
        ? o.instrumentId === null
          ? 'other'
          : 'commission'
        : o.type === 'interest' && o.amount < 0
          ? 'interest'
          : null;
    return kind
      ? [
          {
            accountId: o.accountId,
            instrumentId: o.instrumentId,
            kind,
            date: o.date,
            currency: o.currency,
            amount: -o.amount,
          },
        ]
      : [];
  });
}

/** Purchases and sales, the base of "costs as a part of turnover". */
export const isTurnover = (o: CashOp) => (o.type === 'buy' || o.type === 'sell') && !o.redemption;

import { round2 } from '../common/money.js';
import { nominalOf } from '../prices/catalyst.js';
import type { ParsedOp } from './adapters/adapter.js';

export { sameSecurity } from '@openfiorino/integrations';

/** A trade already saved on the account. */
export interface SavedTrade {
  externalId: string;
  symbol: string;
  type: string;
  day: string;
  quantity: number;
  price: number;
  dayOnly: boolean;
}

/**
 * Pairs the trades of two exports of one broker, one with times and one with days only. Each saved
 * trade answers for one of the file. `skip`: ids of the file already saved with their time; `replace`:
 * saved day-only ids for which the file brings the time.
 */
export function pairTrades(
  ops: ParsedOp[],
  saved: SavedTrade[],
): { skip: Set<string>; replace: Set<string> } {
  const skip = new Set<string>();
  const replace = new Set<string>();
  const known = new Set(saved.map((s) => s.externalId));
  const free = new Map<string, SavedTrade[]>();
  const key = (
    dayOnly: boolean,
    type: string,
    symbol: string,
    day: string,
    quantity: number,
    price: number,
  ) => [dayOnly, type, symbol, day, quantity.toFixed(6), price.toFixed(4)].join('|');
  for (const s of saved) {
    const k = key(s.dayOnly, s.type, s.symbol, s.day, s.quantity, s.price);
    free.set(k, [...(free.get(k) ?? []), s]);
  }
  for (const o of ops) {
    if ((o.type !== 'buy' && o.type !== 'sell') || !o.symbol || !o.quantity || o.price === null) continue;
    if (!o.dayOnly && known.has(o.externalId)) continue;
    const twin = free
      .get(key(!o.dayOnly, o.type, o.symbol, o.time.slice(0, 10), o.quantity, o.price))
      ?.shift();
    if (twin) (o.dayOnly ? skip : replace).add(o.dayOnly ? o.externalId : twin.externalId);
  }
  return { skip, replace };
}

/**
 * Splits the amount paid at redemption into the nominal value of the bonds held and the last interest.
 * Without a known purchase the nominal is taken to be 100 zł, the usual one.
 */
export function redeem(o: ParsedOp, held: number, paid: number | null): ParsedOp[] {
  const nominal = nominalOf(paid);
  const most = Math.floor(o.amount / nominal + 1e-9);
  const quantity = held > 0 ? Math.min(held, most) : most;
  const principal = quantity * nominal;
  const interest = round2(o.amount - principal);
  const { redemption: _, ...op } = o;
  return [
    ...(quantity > 0
      ? [{ ...op, type: 'sell' as const, quantity, price: nominal, priceCurrency: 'PLN', amount: principal }]
      : []),
    ...(interest > 0
      ? [{ ...op, type: 'interest' as const, quantity: null, price: null, amount: interest }]
      : []),
  ];
}

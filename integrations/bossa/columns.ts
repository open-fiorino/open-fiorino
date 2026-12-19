import {
  type Asset,
  type Cell,
  type Operation,
  type OperationType,
  type Parsed,
  parseNumber,
  parseTime,
  round2,
  rowRefs,
  textOf,
} from '../kit/index.js';
import { kindOf } from './kinds.js';
import { accountOf, type BossaTable, type Column, isSummary } from './table.js';

const OUT: ReadonlySet<OperationType> = new Set(['buy', 'fee', 'tax', 'withdrawal']);

/** `20 szt. po 62,50` in a title, for exports that keep the trade in words. */
function tradeInText(s: string): { quantity: number; price: number | null } | null {
  const m =
    /(?<![\d.,])(\d{1,3}(?:\s\d{3})+|\d+)\s*szt\.?(?:.*?(?:po|@|kurs)\s*(\d{1,3}(?:\s\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)?))?/i.exec(
      s,
    );
  if (!m) return null;
  const quantity = parseNumber(m[1]);
  return quantity > 0 ? { quantity, price: m[2] ? parseNumber(m[2]) : null } : null;
}

/** Amounts are in zloty, so a price that gives the amount is in zloty as well, whatever the market. */
const zloty = (price: number, quantity: number, amount: number) =>
  Math.abs(price * quantity - Math.abs(amount)) < 0.02 ? 'PLN' : undefined;

/** Layouts with a column for the security: the securities history and one form of the financial history. */
export function readColumns(rows: Cell[][], { header, col }: BossaTable): Parsed {
  const get = (r: Cell[], k: Column) => (col[k] === undefined ? undefined : r[col[k]]);
  const body = rows.slice(header + 1);
  const amountOf = (r: Cell[]) => parseNumber(get(r, 'value') ?? get(r, 'net'));
  // A file with any negative amount carries the direction itself; otherwise the kind decides it.
  const signed = body.some((r) => amountOf(r) < 0);

  const ref = rowRefs();
  const fills = new Map<string, number>();
  const operations: Operation[] = [];
  const unrecognized: Parsed['unrecognized'] = [];
  const assets: Record<string, Asset> = {};

  body.forEach((r, i) => {
    if (r.every((c) => !textOf(c))) return;
    const source = String(header + 2 + i);
    const label = textOf(get(r, 'kind'));
    const time = parseTime(get(r, 'date'));
    const fee = Math.abs(parseNumber(get(r, 'fee'))) || 0;
    const quantityCell = parseNumber(get(r, 'quantity'));
    const priceCell = parseNumber(get(r, 'price'));
    const net = parseNumber(get(r, 'net'));
    let gross = parseNumber(get(r, 'value'));
    if (!Number.isFinite(gross) && Number.isFinite(net)) {
      gross = Math.sign(net) * (Math.abs(net) + (kindOf(label, net) === 'sell' ? fee : -fee));
    }
    if (!Number.isFinite(gross) && quantityCell > 0 && priceCell >= 0) gross = quantityCell * priceCell;
    if (!time || !Number.isFinite(gross)) {
      const day = textOf(get(r, 'date'));
      if (day && !isSummary(r[0])) unrecognized.push({ source, text: label || day });
      return;
    }
    const type = kindOf(label, gross);
    const amount = round2(
      signed || type === 'other' ? gross : OUT.has(type) ? -Math.abs(gross) : Math.abs(gross),
    );
    const name = textOf(get(r, 'security'));
    const isin = textOf(get(r, 'isin')) || null;
    const asset = isin ?? name;
    const currency = textOf(get(r, 'currency')).toUpperCase() || undefined;
    const description = textOf(get(r, 'comment'));

    const trade = type === 'buy' || type === 'sell';
    let quantity: number | null = null;
    let price: number | undefined;
    if (trade) {
      const inText = Number.isFinite(quantityCell) ? null : tradeInText(`${label} ${description}`);
      quantity = Number.isFinite(quantityCell) ? Math.abs(quantityCell) : (inText?.quantity ?? null);
      if (!quantity || !name) {
        unrecognized.push({ source, text: `${label} ${name}`.trim() });
        return;
      }
      price = Number.isFinite(priceCell) ? priceCell : (inText?.price ?? undefined);
      price ??= round2(Math.abs(amount) / quantity);
    }
    if (name) assets[asset] ??= { name, isin };

    const order = textOf(get(r, 'order'));
    const own = `${order}|${type}`;
    const fill = fills.get(own) ?? 0;
    fills.set(own, fill + 1);
    const charged = trade ? round2(fee) : 0;
    operations.push({
      type,
      date: time.endsWith('T00:00:00') ? time.slice(0, 10) : time,
      changes: [
        ...(trade ? [{ asset, amount: type === 'buy' ? quantity! : -quantity! }] : []),
        { currency: 'PLN', amount: round2(amount - charged) },
      ],
      ...(name && !trade ? { about: asset } : {}),
      ...(price === undefined ? {} : { price }),
      ...(trade ? withCurrency(currency ?? zloty(price!, quantity!, amount)) : {}),
      ...(charged ? { fee: charged } : {}),
      ref: !order ? ref(time, label, name, quantity, amount, description) : fill ? `${own}|${fill}` : own,
      source,
      label,
      ...(description ? { description } : {}),
    });
  });
  return {
    account: {
      number: accountOf(rows.slice(0, header), (s) => parseTime(s) !== null),
      currency: 'PLN',
    },
    assets,
    operations,
    balances: [],
    unrecognized,
  };
}

const withCurrency = (priceCurrency: string | undefined) => (priceCurrency ? { priceCurrency } : {});

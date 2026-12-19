import {
  type Asset,
  type Cell,
  fold,
  isListedBond,
  type Operation,
  type OperationType,
  type Parsed,
  parseNumber,
  parseTime,
  round2,
  rowRefs,
  sameSecurity,
  textOf,
} from '../kit/index.js';
import { kindOf } from './kinds.js';
import { type BossaTable, isSummary } from './table.js';

const DETAILS =
  /^(.+?)\s*\(([A-Z]{2}[A-Z0-9]{9}\d)\)\s*(\d[\d\s]*(?:[.,]\d+)?)\s*x\s*(\d[\d\s]*(?:[.,]\d+)?)\s*([A-Z]{3})\b/;

interface Words {
  name: string;
  isin: string | null;
  trade: { quantity: number; price: number; currency: string } | null;
}

/** The security named in a row: in the details of a trade or in the title. */
function wordsOf(title: string, details: string): Words | null {
  const t = DETAILS.exec(details);
  if (t) {
    const trade = { quantity: parseNumber(t[3]), price: parseNumber(t[4]), currency: t[5] };
    return { name: t[1], isin: t[2], trade };
  }
  const name = /(?:dywidend\S*(?:\s+(?:brutto|netto))?|obligacji)\s+(?:od\s+)?(\S.*)$/i.exec(title)?.[1];
  return name ? { name: name.trim(), isin: null, trade: null } : null;
}

/**
 * The financial history as exported today: one row per cash flow, the newest first, days without hours. A
 * trade is netted with its commission; what is above shares times price becomes the fee. For a bond that
 * difference also holds the interest accrued so far, so the fee stays unknown.
 */
export function readWords(rows: Cell[][], { header, col }: BossaTable): Parsed {
  const ref = rowRefs();
  const operations: Operation[] = [];
  const unrecognized: Parsed['unrecognized'] = [];
  const assets: Record<string, Asset> = {};

  const flows = rows.slice(header + 1).flatMap((r, i) => {
    if (r.every((c) => !textOf(c))) return [];
    const source = String(header + 2 + i);
    const title = textOf(r[col.kind!]);
    const details = textOf(r[col.comment!]);
    const day = parseTime(r[col.date!])?.slice(0, 10);
    const amount = parseNumber(r[col.value!]);
    if (day && Number.isFinite(amount)) {
      return [{ source, title, details, day, amount, words: wordsOf(title, details) }];
    }
    if (textOf(r[col.date!]) && !isSummary(r[0])) unrecognized.push({ source, text: title || details });
    return [];
  });
  const traded = flows.flatMap(({ words: w }) => (w?.isin ? [{ name: w.name, isin: w.isin }] : []));
  const known = [...new Map(traded.map((k) => [k.isin, k])).values()];

  for (const { source, title, details, day, amount, words: w } of flows) {
    const t = fold(title);
    const type: OperationType = t.startsWith('wykup')
      ? 'redemption'
      : t.startsWith('przelew')
        ? amount < 0
          ? 'withdrawal'
          : 'deposit'
        : kindOf(title, amount);
    const security = w && (w.isin ? { name: w.name, isin: w.isin } : sameSecurity(w.name, known));
    const asset = security?.isin ?? w?.name;
    if (asset) assets[asset] ??= { name: security?.name ?? w!.name, isin: security?.isin ?? null };
    const op: Operation = {
      type,
      date: day,
      changes: [{ currency: 'PLN', amount: round2(amount) }],
      ref: `day:${ref(day, title, details, amount)}`,
      source,
      label: title.replace(/:$/, ''),
      ...(details ? { description: details } : {}),
    };
    if (type === 'buy' || type === 'sell') {
      if (!w?.trade?.quantity || !w.trade.price) {
        unrecognized.push({ source, text: `${title} ${details}`.trim() });
        continue;
      }
      const { quantity, price, currency } = w.trade;
      const gross = Math.sign(amount) * round2(quantity * price);
      const fee = round2(gross - amount);
      op.changes.unshift({ asset: asset!, amount: type === 'buy' ? quantity : -quantity });
      op.price = price;
      op.priceCurrency = currency;
      if (!isListedBond(w.name) && currency === 'PLN' && fee > 0) op.fee = fee;
    } else if (type === 'redemption' && (!asset || amount <= 0)) {
      unrecognized.push({ source, text: `${title} ${details}`.trim() });
      continue;
    } else if (asset) op.about = asset;
    operations.push(op);
  }
  return { account: { number: null, currency: 'PLN' }, assets, operations, balances: [], unrecognized };
}

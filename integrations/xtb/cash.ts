import {
  type Asset,
  type Balance,
  type Cell,
  type Operation,
  type OperationType,
  type Parsed,
  parseNumber,
  parseTime,
  type ReadFile,
  round2,
  type Sheets,
} from '../kit/index.js';

/** One row before it becomes an operation. */
interface Row {
  ref: string;
  source: string;
  type: OperationType;
  label: string;
  time: string;
  symbol: string | null;
  name: string | null;
  quantity: number | null;
  price: number | null;
  amount: number;
  comment: string;
}

const COLUMNS: Record<string, string[]> = {
  id: ['id', 'identyfikator', 'nr operacji'],
  type: ['type', 'typ', 'tipo', 'rodzaj'],
  time: ['time', 'time (utc)', 'czas', 'data', 'czas (utc)'],
  amount: ['amount', 'kwota', 'wartość'],
  comment: ['comment', 'komentarz', 'opis'],
  symbol: ['ticker', 'symbol'],
  name: ['instrument', 'nazwa'],
  product: ['product', 'produkt'],
};
const REQUIRED = ['type', 'time', 'amount', 'comment'];
const CURRENCIES = /^(PLN|EUR|USD|GBP|CZK|HUF|RON|CHF)$/;

const norm = (c: Cell | undefined) =>
  String(c ?? '')
    .trim()
    .toLowerCase();

/**
 * `OPEN BUY 34/42.5658 @ 11.7480`: 34 is this fill, 42.5658 the whole order.
 * Exports since the end of 2026 name the ticker too: `OPEN BUY AAA.PL 34 @ 11.7480`.
 */
export function parseTrade(
  comment: string,
): { side: 'buy' | 'sell'; quantity: number; price: number } | null {
  const m =
    /\b(OPEN|CLOSE)\s+(BUY|SELL)\s+(?:[\w.-]{1,20}\s+)?([\d.,]+)(?:\s*\/\s*[\d.,]+)?\s*@\s*([\d.,]+)/i.exec(
      comment,
    );
  if (!m) return null;
  const quantity = parseNumber(m[3]);
  const price = parseNumber(m[4]);
  if (!(quantity > 0) || !(price >= 0)) return null;
  return { side: m[1].toUpperCase() === 'OPEN' ? 'buy' : 'sell', quantity, price };
}

const isCloseTrade = (t: string) => /close trade|profit\/loss|zamknięcie pozycji/.test(t);

function classify(raw: string, amount: number, comment: string): OperationType {
  const t = raw.toLowerCase();
  if (/purchase|zakup|kupno|compra/.test(t)) return 'buy';
  if (/\bsale\b|\bsell\b|sprzeda|vende|venda/.test(t)) return 'sell';
  if (isCloseTrade(t)) return 'cfd';
  if (/withholding|\bwht\b|\btax\b|podatek|iftt/.test(t)) return 'tax';
  if (/dividen|dywidend/.test(t)) return 'dividend';
  if (/interest|odsetk/.test(t)) return 'interest';
  if (/swap|rollover/.test(t)) return 'cfd';
  if (/commission|\bfee\b|prowizj|opłat|stamp duty/.test(t)) return 'fee';
  if (/deposit|withdraw|transfer|wpłat|wypłat|przelew/.test(t)) return amount < 0 ? 'withdrawal' : 'deposit';
  if (/\bWHT\b/.test(comment)) return 'tax';
  return 'other';
}

interface Table {
  sheet: string;
  /** Rows above the first one, the header included. */
  above: number;
  rows: Cell[][];
  col: Record<string, number>;
}

export function findCashTable(sheets: Sheets): Table | null {
  const names = Object.keys(sheets).sort(
    (a, b) => Number(/cash|gotówk/i.test(b)) - Number(/cash|gotówk/i.test(a)),
  );
  for (const name of names) {
    const rows = sheets[name];
    for (let h = 0; h < rows.length; h++) {
      const col: Record<string, number> = {};
      rows[h].forEach((c, i) => {
        for (const [key, aliases] of Object.entries(COLUMNS)) {
          if (col[key] === undefined && aliases.includes(norm(c))) col[key] = i;
        }
      });
      if (REQUIRED.every((k) => col[k] !== undefined))
        return { sheet: name, above: h + 1, rows: rows.slice(h + 1), col };
    }
  }
  return null;
}

/** Value beside or below a label, within the header block of any sheet. */
function labelled(sheets: Sheets, label: RegExp, accept: RegExp): string | null {
  for (const rows of Object.values(sheets)) {
    for (let r = 0; r < Math.min(rows.length, 40); r++) {
      for (let c = 0; c < rows[r].length; c++) {
        if (!label.test(norm(rows[r][c]))) continue;
        const near = [...rows[r].slice(c + 1, c + 4), ...rows.slice(r + 1, r + 6).map((x) => x[c])];
        const hit = near.map((x) => String(x ?? '').trim()).find((x) => accept.test(x));
        if (hit) return hit;
      }
    }
  }
  return null;
}

/** Account currency from the ratio between money paid and the quoted value. */
function guessCurrency(ops: Row[]): string | null {
  const ratio = (suffix: string) => {
    const r = ops
      .filter((o) => o.type === 'buy' && o.symbol?.endsWith(suffix) && o.quantity && o.price)
      .map((o) => Math.abs(o.amount) / (o.quantity! * o.price!))
      .sort((a, b) => a - b);
    return r.length ? r[r.length >> 1] : null;
  };
  const pl = ratio('.PL');
  if (pl) return pl > 0.9 ? 'PLN' : pl > 0.243 ? 'USD' : 'EUR';
  const de = ratio('.DE');
  if (de) return de > 2.5 ? 'PLN' : de > 1.03 ? 'USD' : 'EUR';
  const us = ratio('.US');
  if (us) return us > 2.5 ? 'PLN' : us > 0.98 && us < 1.02 ? 'USD' : 'EUR';
  return null;
}

/**
 * XTB may book a closed position in two rows: the sale gives back the purchase cost and a separate
 * `close trade` row holds the result. Other exports put the whole proceeds into the sale row.
 * The variant whose exchange rate is closer to the one paid at purchase wins, for the file as a whole.
 */
function mergeCloseTrades(ops: Row[]): Row[] {
  const closes = new Map<string, Row[]>();
  const bought = new Map<string, { value: number; amount: number }>();
  const key = (o: Row) => `${o.symbol}|${o.time}`;
  for (const o of ops) {
    if (o.type === 'cfd' && o.symbol && isCloseTrade(o.label.toLowerCase())) {
      closes.set(key(o), [...(closes.get(key(o)) ?? []), o]);
    }
    if (o.type === 'buy' && o.symbol && o.price) {
      const b = bought.get(o.symbol) ?? { value: 0, amount: 0 };
      b.value += o.quantity! * o.price;
      b.amount += Math.abs(o.amount);
      bought.set(o.symbol, b);
    }
  }
  const pairs: [Row, Row][] = [];
  for (const o of ops) {
    if (o.type !== 'sell') continue;
    const profit = closes.get(key(o))?.shift();
    if (profit) pairs.push([o, profit]);
  }
  if (!pairs.length) return ops;
  let alone = 0;
  let summed = 0;
  for (const [sale, profit] of pairs) {
    const b = bought.get(sale.symbol!);
    if (!b?.value || !sale.price) continue;
    const rate = b.amount / b.value;
    const value = sale.quantity! * sale.price * rate;
    alone += Math.abs(Math.log(Math.max(sale.amount, 0.01) / value)) * value;
    summed += Math.abs(Math.log(Math.max(sale.amount + profit.amount, 0.01) / value)) * value;
  }
  const drop = new Set<Row>();
  for (const [sale, profit] of pairs) {
    if (summed <= alone) sale.amount = round2(sale.amount + profit.amount);
    drop.add(profit);
  }
  return ops.filter((o) => !drop.has(o));
}

/** The file's own list of open positions: how many units of each ticker are held at its end. */
function openPositions(sheets: Sheets): Balance[] {
  const rows =
    Object.entries(sheets).find(([name]) => /open positions|otwarte pozycje/i.test(name))?.[1] ?? [];
  const head = rows.findIndex((r) => r.some((c) => norm(c) === 'instrument/position'));
  if (head < 0) return [];
  const [symbol, category, volume] = ['ticker', 'category', 'volume'].map((k) =>
    rows[head].findIndex((c) => norm(c) === k),
  );
  if (Math.min(symbol, category, volume) < 0) return [];
  const held = new Map<string, number>();
  // Only the row that sums an instrument up has a category; its positions follow without one.
  for (const r of rows.slice(head + 1)) {
    if (!/^(stock|etf)$/.test(norm(r[category]))) continue;
    const key = String(r[symbol]).trim().toUpperCase();
    held.set(key, (held.get(key) ?? 0) + parseNumber(r[volume]));
  }
  return [...held].map(([asset, amount]) => ({ date: null, asset, amount }));
}

/** The `Cash Operations` sheet of an xStation export, or the older CSV and HTML with the same columns. */
export function readCash({ name: filename, sheets }: ReadFile): Parsed {
  const table = findCashTable(sheets);
  const unrecognized: Parsed['unrecognized'] = [];
  const seen = new Map<string, number>();
  let rows: Row[] = [];
  const get = (r: Cell[], k: string) => (table?.col[k] === undefined ? undefined : r[table.col[k]]);

  for (const [i, r] of (table?.rows ?? []).entries()) {
    const line = String(table!.above + i + 1);
    const source = Object.keys(sheets).length > 1 ? `${table!.sheet}!${line}` : line;
    const label = String(get(r, 'type') ?? '').trim();
    const comment = String(get(r, 'comment') ?? '').trim();
    const time = parseTime(get(r, 'time'));
    const amount = parseNumber(get(r, 'amount'));
    if (!time) {
      // A table that ends (totals, the next section) has rows without a date.
      if (label && !/^(total|razem|suma)/i.test(label) && Number.isFinite(amount) && get(r, 'time')) {
        unrecognized.push({ source, text: label });
      }
      continue;
    }
    if (!Number.isFinite(amount)) {
      unrecognized.push({ source, text: label });
      continue;
    }
    const symbol =
      String(get(r, 'symbol') ?? '')
        .trim()
        .toUpperCase() || null;
    const trade = symbol ? parseTrade(comment) : null;
    let type = classify(label, amount, comment);
    if (type === 'buy' || type === 'sell' || (type === 'other' && trade)) {
      if (!trade) {
        unrecognized.push({ source, text: `${label}: ${comment}` });
        continue;
      }
      type = trade.side;
    }
    const id = get(r, 'id');
    let ref = id === null || id === undefined || id === '' ? '' : String(id).trim();
    if (!ref) {
      const base = `${time}|${symbol ?? ''}|${amount}|${comment}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      ref = `row:${base}|${n}`;
    }
    const moved = type === 'buy' || type === 'sell';
    rows.push({
      ref,
      source,
      type,
      label,
      time,
      symbol,
      name: String(get(r, 'name') ?? '').trim() || null,
      quantity: moved ? trade!.quantity : null,
      price: moved ? trade!.price : null,
      amount: round2(amount),
      comment,
    });
  }

  rows = mergeCloseTrades(rows);
  const inName = /(?:^|[_\W])(PLN|EUR|USD|GBP|CZK|HUF|RON)(?=[_\W]|$)/i.exec(filename)?.[1].toUpperCase();
  const currency = labelled(sheets, /^(currency|waluta)$/, CURRENCIES) ?? inName ?? guessCurrency(rows);
  const assets: Record<string, Asset> = {};
  for (const r of rows) {
    if (r.symbol && !assets[r.symbol]?.name) assets[r.symbol] = { name: r.name, symbol: r.symbol };
  }
  return {
    account: {
      number:
        labelled(
          sheets,
          /^(account number|account|numer rachunku|numer konta|rachunek)$/,
          /^(?=.*\d)[A-Z0-9-]{4,20}$/i,
        ) ??
        /(?:^|\D)(\d{6,10})(?=\D|$)/.exec(filename)?.[1] ??
        null,
      currency,
    },
    assets,
    operations: rows.map((r): Operation => ({
      type: r.type,
      date: r.time,
      changes: [
        ...(r.quantity ? [{ asset: r.symbol!, amount: r.type === 'buy' ? r.quantity : -r.quantity }] : []),
        { currency: currency ?? 'PLN', amount: r.amount },
      ],
      ...(r.symbol && !r.quantity ? { about: r.symbol } : {}),
      ...(r.price === null ? {} : { price: r.price }),
      ref: r.ref,
      source: r.source,
      label: r.label,
      ...(r.comment ? { description: r.comment } : {}),
    })),
    balances: openPositions(sheets),
    unrecognized,
  };
}

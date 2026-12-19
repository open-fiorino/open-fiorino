import { round2 } from '../../../common/money.js';
import type { Cell } from '../../sheets.js';
import { BrokerFormatError, type BrokerFile, type OpType, type ParsedOp } from '../adapter.js';
import { classify, parseNumber, parseTime, rowIds, symbolOf } from '../common.js';
import { tr } from '../../../i18n/texts.js';
import { catalystName } from '../../../prices/catalyst.js';
import { DAY_ID, sameSecurity } from '../../settle.js';

/** Header names after `fold`: lower case, no Polish letters, no `#` or trailing colon. */
const COLUMNS = {
  date: ['data', 'data operacji', 'data transakcji', 'data ksiegowania', 'data rozliczenia', 'data i czas'],
  kind: ['-', 'k/s', 'operacja', 'rodzaj', 'rodzaj operacji', 'typ operacji', 'tytul operacji', 'tytul'],
  security: ['papier', 'walor', 'nazwa papieru', 'nazwa waloru', 'papier wartosciowy'],
  isin: ['isin', 'kod isin'],
  quantity: ['ilosc', 'liczba', 'ilosc papierow', 'liczba papierow', 'liczba sztuk'],
  price: ['cena', 'kurs', 'cena jednostkowa', 'kurs transakcji'],
  value: ['wartosc', 'kwota', 'wartosc transakcji', 'wartosc brutto', 'kwota operacji'],
  fee: ['prowizja', 'oplata', 'prowizja maklerska'],
  net: ['po prowizji', 'wartosc po prowizji', 'kwota po prowizji', 'wartosc netto'],
  currency: ['waluta'],
  comment: ['opis', 'szczegoly', 'komentarz', 'uwagi'],
  order: ['nr zlecenia', 'numer zlecenia', 'nr transakcji', 'numer transakcji', 'nr operacji'],
} as const;
type Column = keyof typeof COLUMNS;

const fold = (c: Cell | undefined) =>
  String(c ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^#/, '')
    .replace(/:$/, '')
    .replace(/\s+/g, ' ')
    .trim();

const text = (c: Cell | undefined) => String(c ?? '').trim();

export interface BossaTable {
  header: number;
  col: Partial<Record<Column, number>>;
  /** `Historia papierów`: one row per trade, the commission in its own column. */
  trades: boolean;
  /** `Historia finansowa` as exported today: a title, details and an amount, the security in words. */
  words: boolean;
}

/**
 * The header row, found by names. A security column, or the exact four columns of the financial
 * history, tells a brokerage history from a bank statement, which has a date, a title and an amount too.
 */
export function findBossaTable(rows: Cell[][]): BossaTable | null {
  for (let h = 0; h < Math.min(rows.length, 40); h++) {
    const col: Partial<Record<Column, number>> = {};
    rows[h].forEach((c, i) => {
      const name = fold(c);
      for (const [key, aliases] of Object.entries(COLUMNS) as [Column, readonly string[]][]) {
        if (col[key] === undefined && aliases.includes(name)) col[key] = i;
      }
    });
    const money = col.value !== undefined || col.net !== undefined;
    if (col.date !== undefined && col.kind !== undefined && col.security !== undefined && money) {
      return { header: h, col, trades: col.fee !== undefined && col.quantity !== undefined, words: false };
    }
    const names = rows[h].map(fold).filter(Boolean).join(';');
    if (names === 'data;tytul operacji;szczegoly;kwota')
      return { header: h, col, trades: false, words: true };
  }
  return null;
}

/** Kind of a Bossa operation; fees and taxes first, because their titles name the trade too. */
function kindOf(raw: string, amount: number): OpType {
  const t = fold(raw);
  if (/podat/.test(t)) return 'tax';
  if (/prowizj|oplat/.test(t)) return 'fee';
  // "Wypłata dywidendy" and "Wypłata odsetek" come in, so they go before the withdrawal.
  if (/dywid/.test(t)) return 'dividend';
  if (/odset|kupon/.test(t)) return 'interest';
  if (/wyplat|przelew wych/.test(t)) return 'withdrawal';
  if (/wplat|przelew przych/.test(t)) return 'deposit';
  if (/kupn|zakup|^k$/.test(t)) return 'buy';
  if (/sprzeda|^s$/.test(t)) return 'sell';
  return classify(raw, amount);
}

/** Amounts are in zloty, so a price that gives the amount is in zloty as well, whatever the market. */
const zloty = (price: number, quantity: number | null, amount: number) =>
  quantity && Math.abs(price * quantity - Math.abs(amount)) < 0.02 ? 'PLN' : null;

const OUT: ReadonlySet<OpType> = new Set(['buy', 'fee', 'tax', 'withdrawal']);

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

/** Listed bonds are quoted in percent; the price of one bond follows from what was paid. */
function bondPrice(price: number, quantity: number, paid: number): number {
  const times = 10 ** Math.max(0, Math.round(Math.log10(Math.abs(paid) / (quantity * price))));
  return Number.isFinite(times) ? round2(price * times) : price;
}

const DETAILS =
  /^(.+?)\s*\(([A-Z]{2}[A-Z0-9]{9}\d)\)\s*(\d[\d\s]*(?:[.,]\d+)?)\s*x\s*(\d[\d\s]*(?:[.,]\d+)?)\s*([A-Z]{3})\b/;

interface Words {
  label: string;
  isin: string | null;
  quantity: number | null;
  price: number | null;
  currency: string | null;
}

/** The security named in a row of the financial history: in the details of a trade or in the title. */
function wordsOf(title: string, details: string): Words | null {
  const t = DETAILS.exec(details);
  if (t) {
    return { label: t[1], isin: t[2], quantity: parseNumber(t[3]), price: parseNumber(t[4]), currency: t[5] };
  }
  const name = /(?:dywidend\S*(?:\s+(?:brutto|netto))?|obligacji)\s+(?:od\s+)?(\S.*)$/i.exec(title)?.[1];
  return name ? { label: name.trim(), isin: null, quantity: null, price: null, currency: null } : null;
}

/**
 * The financial history: one row per cash flow, the newest first, days without hours. A trade is netted
 * with its commission; what is above shares times price becomes the fee. For a bond that difference
 * also holds the interest accrued so far, so the amount stays whole.
 */
function readWords(body: Cell[][], col: BossaTable['col'], unread: string[]): ParsedOp[] {
  const id = rowIds();
  const ops: ParsedOp[] = [];
  const parsed = body.flatMap((r) => {
    if (r.every((c) => !text(c))) return [];
    const title = text(r[col.kind!]);
    const details = text(r[col.comment!]);
    const time = parseTime(r[col.date!]);
    const amount = parseNumber(r[col.value!]);
    if (time && Number.isFinite(amount)) return [{ title, details, time, amount }];
    if (text(r[col.date!]) && !/^(razem|suma|saldo)/i.test(fold(r[0]))) unread.push(title || details);
    return [];
  });
  const traded = parsed.flatMap(({ title, details }) => {
    const w = wordsOf(title, details);
    return w?.isin ? [{ name: w.label, isin: w.isin }] : [];
  });
  const known = [...new Map(traded.map((k) => [k.isin, k])).values()];
  for (const { title, details, time, amount } of parsed) {
    const redemption = fold(title).startsWith('wykup');
    const type = redemption
      ? 'sell'
      : fold(title).startsWith('przelew')
        ? transfer(amount)
        : kindOf(title, amount);
    const w = wordsOf(title, details);
    const same = w && (w.isin ? { name: w.label, isin: w.isin } : sameSecurity(w.label, known));
    const label = same?.name ?? w?.label ?? null;
    const isin = same?.isin ?? null;
    const op: ParsedOp = {
      externalId: `${DAY_ID}${id(time.slice(0, 10), title, details, amount)}`,
      type,
      rawType: title.replace(/:$/, ''),
      time,
      symbol: label ? symbolOf(label, isin, w?.currency) : null,
      name: label,
      isin,
      quantity: null,
      price: null,
      amount: round2(amount),
      comment: details,
      dayOnly: true,
    };
    if (type !== 'buy' && type !== 'sell') ops.push(op);
    else if (redemption && op.symbol && amount > 0) ops.push({ ...op, redemption: true });
    else if (!w?.quantity || !w.price || !op.symbol) unread.push(`${title} ${details}`.trim());
    else {
      const bond = catalystName(op.symbol) !== null;
      const price = bond ? bondPrice(w.price, w.quantity, amount) : w.price;
      const gross = Math.sign(amount) * round2(w.quantity * price);
      const fee = round2(gross - amount);
      const split = !bond && w.currency === 'PLN' && fee > 0;
      ops.push({
        ...op,
        quantity: w.quantity,
        price,
        priceCurrency: w.currency,
        amount: split ? gross : op.amount,
      });
      if (split) {
        ops.push({
          ...op,
          externalId: `${op.externalId}|fee`,
          type: 'fee',
          rawType: 'Prowizja',
          amount: -fee,
        });
      }
    }
  }
  return ops;
}

const transfer = (amount: number): OpType => (amount < 0 ? 'withdrawal' : 'deposit');

function accountOf(lines: Cell[][]): string | null {
  for (const r of lines) {
    for (const c of r) {
      for (const [m] of text(c).matchAll(/\d{2}-\d{2}-\d{4,8}/g)) {
        if (m.length > 10 || !parseTime(m)) return m;
      }
    }
  }
  return null;
}

/**
 * Bossa's history exports: `Historia papierów` (trades, commission in a column) and `Historia
 * finansowa` (every cash flow). A commission is always its own `fee` operation, like other adapters do;
 * the trade keeps the gross value.
 */
export function parseBossa(rows: Cell[][], filename = ''): BrokerFile {
  const table = findBossaTable(rows);
  if (!table) {
    throw new BrokerFormatError(tr('imports.bossaNotFound'));
  }
  const { col } = table;
  const get = (r: Cell[], k: Column) => (col[k] === undefined ? undefined : r[col[k]]);
  const body = rows.slice(table.header + 1);
  const amountOf = (r: Cell[]) => parseNumber(get(r, 'value') ?? get(r, 'net'));
  // A file with any negative amount carries the direction itself; otherwise the kind decides it.
  const signed = body.some((r) => amountOf(r) < 0);

  const id = rowIds();
  const unread: string[] = [];
  const ops = table.words ? readWords(body, col, unread) : [];
  const unknown = new Map<string, number>();
  const foreign = new Set<string>();
  const fills = new Map<string, number>();

  for (const o of table.words ? ops : []) {
    if (o.type === 'other') unknown.set(o.rawType, (unknown.get(o.rawType) ?? 0) + 1);
    if (o.priceCurrency && o.priceCurrency !== 'PLN') foreign.add(o.priceCurrency);
  }
  for (const r of table.words ? [] : body) {
    if (r.every((c) => !text(c))) continue;
    const rawType = text(get(r, 'kind'));
    const time = parseTime(get(r, 'date'));
    const fee = Math.abs(parseNumber(get(r, 'fee'))) || 0;
    const quantityCell = parseNumber(get(r, 'quantity'));
    const priceCell = parseNumber(get(r, 'price'));
    const net = parseNumber(get(r, 'net'));
    let gross = parseNumber(get(r, 'value'));
    if (!Number.isFinite(gross) && Number.isFinite(net)) {
      gross = Math.sign(net) * (Math.abs(net) + (kindOf(rawType, net) === 'sell' ? fee : -fee));
    }
    if (!Number.isFinite(gross) && quantityCell > 0 && priceCell >= 0) gross = quantityCell * priceCell;
    if (!time || !Number.isFinite(gross)) {
      if (text(get(r, 'date')) && !/^(razem|suma|saldo)/i.test(fold(r[0]))) {
        unread.push(rawType || text(get(r, 'date')));
      }
      continue;
    }
    const type = kindOf(rawType, gross);
    const amount = round2(
      signed || type === 'other' ? gross : OUT.has(type) ? -Math.abs(gross) : Math.abs(gross),
    );
    const label = text(get(r, 'security'));
    const currency = text(get(r, 'currency')).toUpperCase() || null;
    if (currency && currency !== 'PLN') foreign.add(currency);
    const isin = text(get(r, 'isin')) || null;
    const symbol = label ? symbolOf(label, isin, currency) : null;
    const comment = text(get(r, 'comment'));

    let quantity: number | null = null;
    let price: number | null = null;
    if (type === 'buy' || type === 'sell') {
      const inText = Number.isFinite(quantityCell) ? null : tradeInText(`${rawType} ${comment}`);
      quantity = Number.isFinite(quantityCell) ? Math.abs(quantityCell) : (inText?.quantity ?? null);
      price = Number.isFinite(priceCell) ? priceCell : (inText?.price ?? null);
      if (!quantity || !symbol) {
        unread.push(`${rawType} ${label}`.trim());
        continue;
      }
      price ??= round2(Math.abs(amount) / quantity);
      if (catalystName(symbol)) price = bondPrice(price, quantity, amount);
    } else if (type === 'other') unknown.set(rawType, (unknown.get(rawType) ?? 0) + 1);

    const order = text(get(r, 'order'));
    const own = `${order}|${type}`;
    const fill = fills.get(own) ?? 0;
    fills.set(own, fill + 1);
    const externalId = !order
      ? id(time, rawType, label, quantity, amount, comment)
      : fill
        ? `${own}|${fill}`
        : own;
    ops.push({
      externalId,
      type,
      rawType,
      time,
      symbol,
      name: label || null,
      isin,
      quantity,
      price,
      priceCurrency: price === null ? null : (currency ?? zloty(price, quantity, amount)),
      amount,
      comment,
    });
    if (fee && (type === 'buy' || type === 'sell')) {
      ops.push({
        externalId: `${externalId}|fee`,
        type: 'fee',
        rawType: 'Prowizja',
        time,
        symbol,
        name: label,
        isin,
        quantity: null,
        price: null,
        amount: -round2(fee),
        comment,
      });
    }
  }
  if (!ops.length) throw new BrokerFormatError(tr('imports.bossaEmpty'));

  const warnings: string[] = [];
  if (unread.length) {
    warnings.push(tr('imports.unreadRows', { count: unread.length, example: unread[0].slice(0, 80) }));
  }
  for (const [t, n] of unknown) {
    warnings.push(tr('imports.unknownKind', { kind: t, n }));
  }
  if (foreign.size) {
    warnings.push(tr('imports.foreignCurrency', { currencies: [...foreign].join(', ') }));
  }
  const top = `${filename.replace(/_/g, ' ')} ${rows
    .slice(0, table.header)
    .map((r) => r.map(text).join(' '))
    .join(' ')}`;
  return {
    account: accountOf(rows.slice(0, table.header)),
    currency: 'PLN',
    currencyGuessed: false,
    wrapper: /\bIKZE\b/i.test(top) ? 'ikze' : /\bIKE\b/i.test(top) ? 'ike' : null,
    ops: ops.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0)),
    warnings,
  };
}

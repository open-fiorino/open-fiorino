import { round2 } from '../../../common/money.js';
import type { Cell } from '../../sheets.js';
import { BrokerFormatError, type BrokerFile, type OpType, type ParsedOp } from '../adapter.js';
import { classify, parseNumber, parseTime, rowIds, symbolOf } from '../common.js';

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
}

/**
 * The header row, found by names. A security column is required: it is what tells a brokerage
 * history from a bank statement, which has a date, a title and an amount too.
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
      return { header: h, col, trades: col.fee !== undefined && col.quantity !== undefined };
    }
  }
  return null;
}

/** Kind of a Bossa operation; fees and taxes first, because their titles name the trade too. */
function kindOf(raw: string, amount: number): OpType {
  const t = fold(raw);
  if (/podat/.test(t)) return 'tax';
  if (/prowizj|oplat/.test(t)) return 'fee';
  if (/wyplat|przelew wych/.test(t)) return 'withdrawal';
  if (/wplat|przelew przych/.test(t)) return 'deposit';
  if (/kupn|zakup|^k$/.test(t)) return 'buy';
  if (/sprzeda|^s$/.test(t)) return 'sell';
  if (/dywid/.test(t)) return 'dividend';
  if (/odset|kupon/.test(t)) return 'interest';
  return classify(raw, amount);
}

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
    throw new BrokerFormatError(
      'Nie znalazłem w pliku historii operacji z Bossy. W serwisie bossa.pl wybierz Portfel → Historia finansowa, zaznacz „Eksportuj do CSV” i wgraj ten plik.',
    );
  }
  const { col } = table;
  const get = (r: Cell[], k: Column) => (col[k] === undefined ? undefined : r[col[k]]);
  const body = rows.slice(table.header + 1);
  const amountOf = (r: Cell[]) => parseNumber(get(r, 'value') ?? get(r, 'net'));
  // A file with any negative amount carries the direction itself; otherwise the kind decides it.
  const signed = body.some((r) => amountOf(r) < 0);

  const id = rowIds();
  const ops: ParsedOp[] = [];
  const unread: string[] = [];
  const unknown = new Map<string, number>();
  const foreign = new Set<string>();
  const fills = new Map<string, number>();

  for (const r of body) {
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
      priceCurrency: price === null ? null : currency,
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
  if (!ops.length)
    throw new BrokerFormatError('Plik z Bossy ma właściwy układ, ale nie zawiera żadnych operacji.');

  const warnings: string[] = [];
  if (unread.length) {
    warnings.push(`Nie udało się odczytać wierszy: ${unread.length} (np. „${unread[0].slice(0, 80)}”).`);
  }
  for (const [t, n] of unknown) {
    warnings.push(`Nieznany rodzaj operacji „${t}” (${n}). Zapisałem ją bez wpływu na wynik akcji.`);
  }
  if (foreign.size) {
    warnings.push(
      `Część operacji jest w walucie ${[...foreign].join(', ')}. Kwoty zapisałem tak, jak są w pliku.`,
    );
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

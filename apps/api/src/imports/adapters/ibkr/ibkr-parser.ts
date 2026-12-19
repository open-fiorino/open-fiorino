import { round2 } from '../../../common/money.js';
import { readCsv } from '../../sheets.js';
import { BrokerFormatError, type BrokerFile, type OpType, type ParsedOp } from '../adapter.js';
import { classify, parseNumber, rowIds, symbolOf } from '../common.js';

type Kind = 'account' | 'trade' | 'cash' | 'corporate';

/** One row of a Flex Query section; field names folded by `field`, so XML and CSV read alike. */
interface FlexRecord {
  kind: Kind;
  f: Record<string, string>;
}

interface FlexReport {
  records: FlexRecord[];
  /** Account ids of the statements, for a file with no account column. */
  statements: string[];
  /** The query had a Trades or a Cash Transactions section, even an empty one. */
  sections: boolean;
}

const ALIASES: Record<string, string> = {
  currencyprimary: 'currency',
  assetclass: 'assetcategory',
  clientaccountid: 'accountid',
};

export const field = (name: string) => {
  const k = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return ALIASES[k] ?? k;
};

const XML_KINDS: Record<string, Kind> = {
  AccountInformation: 'account',
  Trade: 'trade',
  CashTransaction: 'cash',
  CorporateAction: 'corporate',
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e] ?? m;
    const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });

const attributes = (s: string) => {
  const f: Record<string, string> = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    f[field(m[1])] = decode(m[2] ?? m[3]).trim();
  }
  return f;
};

const trimDots = (s: string | undefined) => {
  if (s === undefined) return undefined;
  let end = s.length;
  while (end > 0 && s[end - 1] === '.') end--;
  return s.slice(0, end);
};

export const isFlexXml = (text: string) =>
  /<Flex(QueryResponse|StatementResponse)\b/.test(text.slice(0, 4000));

function errorMessage(text: string): string | null {
  const response = /<FlexStatementResponse\b/.exec(text);
  if (!response) return null;
  const start = text.indexOf('<ErrorMessage>', response.index);
  const end = start < 0 ? -1 : text.indexOf('</ErrorMessage>', start);
  return end < 0 ? null : text.slice(start + '<ErrorMessage>'.length, end);
}

export function readFlexXml(text: string): FlexReport {
  const failed = errorMessage(text);
  if (failed !== null || !/<FlexQueryResponse\b/.test(text)) {
    const message = failed !== null ? decode(failed).trim() : 'brak raportu';
    throw new BrokerFormatError(
      `Interactive Brokers zwrócił komunikat zamiast raportu („${message}”). W Client Portal otwórz Performance & Reports → Flex Queries, uruchom zapytanie jeszcze raz i wgraj pobrany plik XML lub CSV.`,
    );
  }
  const records: FlexRecord[] = [];
  const statements: string[] = [];
  // Attribute values may hold an unescaped `>`, so the tag ends only outside quotes.
  for (const m of text.matchAll(/<(\w+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*\/?>/g)) {
    if (m[1] === 'FlexStatement') {
      const id = attributes(m[2]).accountid;
      if (id) statements.push(id);
    }
    const kind = XML_KINDS[m[1]];
    if (kind) records.push({ kind, f: attributes(m[2]) });
  }
  return { records, statements, sections: /<(Trades|CashTransactions)\b/.test(text) };
}

/** Field names a header row is recognised by; data rows never hold three of them. */
const KNOWN = new Set([
  'accountid',
  'currency',
  'fxratetobase',
  'assetcategory',
  'symbol',
  'description',
  'isin',
  'tradeid',
  'transactionid',
  'datetime',
  'tradedate',
  'quantity',
  'tradeprice',
  'proceeds',
  'ibcommission',
  'buysell',
  'amount',
  'type',
  'levelofdetail',
  'accounttype',
]);
const MARKERS = new Set(['BOF', 'BOA', 'BOS', 'EOS', 'EOA', 'EOF']);

function kindOf(fields: Set<string>): Kind | null {
  if (fields.has('tradeprice') || fields.has('buysell')) return 'trade';
  if (
    fields.has('actiondescription') ||
    (fields.has('type') && fields.has('quantity') && fields.has('proceeds'))
  ) {
    return 'corporate';
  }
  if (fields.has('type') && fields.has('amount')) return 'cash';
  if (fields.has('accounttype') || fields.has('dateopened') || fields.has('customertype')) return 'account';
  return null;
}

const csvHeader = (row: string[]) => row.filter((c) => KNOWN.has(field(c))).length >= 3;

/** A Flex Query CSV header: the account column plus a trade or cash id, or the commission. */
export function isFlexCsvHeader(row: string[]): boolean {
  const f = new Set(row.map(field));
  return f.has('accountid') && (f.has('tradeid') || f.has('transactionid') || f.has('ibcommission'));
}

export const csvRows = (text: string) => readCsv(text).map((r) => r.map((c) => String(c ?? '').trim()));

/**
 * Flex CSV: every section has its own header row. Marker rows (`BOF`, `BOS`…) and the
 * `HEADER`/`DATA` line descriptors are optional in the query settings, so both are tolerated.
 */
export function readFlexCsv(text: string): FlexReport {
  const records: FlexRecord[] = [];
  const statements: string[] = [];
  let header: string[] | null = null;
  let kind: Kind | null = null;
  let sections = false;
  for (let row of csvRows(text)) {
    if (row.every((c) => !c)) continue;
    const marker = row[0].toUpperCase();
    if (MARKERS.has(marker)) {
      if (marker === 'BOA' && row[1]) statements.push(row[1]);
      continue;
    }
    if ((marker === 'HEADER' || marker === 'DATA') && row.length > 2) row = row.slice(2);
    if (marker === 'HEADER' || (marker !== 'DATA' && csvHeader(row))) {
      header = row.map(field);
      kind = kindOf(new Set(header));
      if (kind === 'trade' || kind === 'cash') sections = true;
      continue;
    }
    if (!header || !kind) continue;
    const f: Record<string, string> = {};
    header.forEach((h, i) => {
      if (h && f[h] === undefined) f[h] = row[i] ?? '';
    });
    records.push({ kind, f });
  }
  return { records, statements, sections };
}

/** `yyyyMMdd`, `yyyyMMdd;HHmmss`, `yyyy-MM-dd`, `yyyy-MM-dd, HH:mm:ss` and the like. */
export function flexTime(s: string | undefined): string | null {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})(?:[;,T\s]+(\d{2}):?(\d{2}):?(\d{2})?)?/.exec(s?.trim() ?? '');
  if (!m) return null;
  const out = `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? '00'}:${m[5] ?? '00'}:${m[6] ?? '00'}`;
  const d = new Date(`${out}Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 19) !== out ? null : out;
}

/** IBKR exchange codes for the markets our symbols know. */
const EXCHANGES: Record<string, string> = {
  NYSE: 'US',
  NASDAQ: 'US',
  ARCA: 'US',
  AMEX: 'US',
  BATS: 'US',
  ISLAND: 'US',
  IEX: 'US',
  PINK: 'US',
  LSE: 'UK',
  LSEETF: 'UK',
  IBIS: 'DE',
  IBIS2: 'DE',
  FWB: 'DE',
  FWB2: 'DE',
  GETTEX: 'DE',
  TGATE: 'DE',
  SBF: 'FR',
  AEB: 'NL',
  BVME: 'IT',
  'BVME.ETF': 'IT',
  BM: 'ES',
  EBS: 'CH',
  VIRTX: 'CH',
  WSE: 'PL',
  VSE: 'AT',
  SFB: 'SE',
  OSE: 'NO',
  'ENEXT.BE': 'BE',
  BVL: 'PT',
  ISED: 'IE',
};

/** Trades and their own kinds of rows; anything else (orders, lots, summaries) would double them. */
const DETAIL = new Set(['', 'EXECUTION', 'DETAIL']);
const SECURITIES = new Set(['STK', 'ETF', 'FUND']);

function cashKind(raw: string, amount: number): OpType {
  const t = raw.toLowerCase();
  if (/withholding|871\(m\)/.test(t)) return 'tax';
  if (/dividend|in lieu/.test(t)) return 'dividend';
  if (/deposit|withdraw/.test(t)) return amount < 0 ? 'withdrawal' : 'deposit';
  if (/interest/.test(t)) return 'interest';
  if (/fee|commission/.test(t)) return 'fee';
  return classify(raw, amount);
}

/**
 * Operations from one Flex Query statement. Amounts go to the base currency through each row's
 * `fxRateToBase`; prices stay in the trade currency. Splits are not operations: the app takes them
 * from market prices.
 */
export function parseFlex(report: FlexReport): BrokerFile {
  const { records } = report;
  const accounts = new Set([...report.statements, ...records.map((r) => r.f.accountid).filter(Boolean)]);
  if (accounts.size > 1) {
    throw new BrokerFormatError(
      `Raport obejmuje kilka rachunków (${[...accounts].join(', ')}). Utwórz w Interactive Brokers osobny Flex Query dla każdego rachunku i wgraj pliki po kolei.`,
    );
  }
  if (!report.sections) {
    throw new BrokerFormatError(
      'Raport Flex Query nie ma sekcji Trades ani Cash Transactions. W Client Portal (Performance & Reports → Flex Queries) dodaj do zapytania sekcje Trades, Cash Transactions, Corporate Actions i Account Information, uruchom je i wgraj nowy plik.',
    );
  }

  const info = records.find((r) => r.kind === 'account' && r.f.currency)?.f.currency.toUpperCase();
  const atPar = records.filter((r) => parseNumber(r.f.fxratetobase) === 1 && r.f.currency);
  const currency = info ?? atPar[0]?.f.currency.toUpperCase() ?? 'USD';

  const rates = new Map<string, number>([[currency, 1]]);
  for (const { f } of records) {
    const rate = parseNumber(f.fxratetobase);
    const cur = f.currency?.toUpperCase();
    if (!cur || !(rate > 0)) continue;
    rates.set(cur, rate);
    const day = flexTime(f.datetime ?? f.tradedate ?? f.reportdate)?.slice(0, 10);
    if (day) rates.set(`${cur}|${day}`, rate);
  }
  const rateOf = (cur: string | undefined, day: string, own?: string): number => {
    const r = parseNumber(own);
    if (r > 0) return r;
    const c = cur?.toUpperCase() || currency;
    return rates.get(`${c}|${day}`) ?? rates.get(c) ?? NaN;
  };

  const known = new Map<string, string>();
  const symbolFor = (f: Record<string, string>): string | null => {
    const raw = f.symbol?.trim().toUpperCase().replace(/\s+/g, '.');
    const label = trimDots(raw);
    if (!label) return null;
    const key = f.conid || f.isin;
    const seen = key && known.get(key);
    if (seen) return seen;
    const market =
      EXCHANGES[f.listingexchange?.toUpperCase() ?? ''] ?? symbolOf('X', f.isin, f.currency)!.slice(2);
    const symbol = `${label}.${market}`;
    if (key) known.set(key, symbol);
    return symbol;
  };

  const ops: ParsedOp[] = [];
  const id = rowIds();
  const unread: string[] = [];
  const skipped = new Map<string, number>();
  const splits = new Set<string>();
  const actions: string[] = [];
  const unknown = new Map<string, number>();

  const trades = records.filter(
    (r) => r.kind === 'trade' && DETAIL.has(r.f.levelofdetail?.toUpperCase() ?? ''),
  );
  for (const { f } of trades) {
    const time = flexTime(f.datetime || f.tradedate);
    const quantity = parseNumber(f.quantity);
    const proceeds = parseNumber(f.proceeds);
    const category = f.assetcategory?.toUpperCase() ?? '';
    const day = time?.slice(0, 10) ?? '';
    const rate = rateOf(f.currency, day, f.fxratetobase);
    const ref = f.tradeid || f.transactionid;
    const externalId = ref ? `trade:${ref}` : id(time, f.symbol, quantity, proceeds);
    if (!time || !quantity || !Number.isFinite(proceeds) || !Number.isFinite(rate)) {
      unread.push(`${f.buysell ?? ''} ${f.symbol ?? ''}`.trim() || f.description || '?');
      continue;
    }
    const isSecurity = SECURITIES.has(category);
    if (!isSecurity) skipped.set(category || '?', (skipped.get(category || '?') ?? 0) + 1);
    const symbol = isSecurity ? symbolFor(f) : null;
    const name = f.description || null;
    if (isSecurity) {
      const side = quantity > 0 ? 'buy' : 'sell';
      ops.push({
        externalId,
        type: side,
        rawType: f.buysell || side.toUpperCase(),
        time,
        symbol,
        name,
        quantity: Math.abs(quantity),
        price: parseNumber(f.tradeprice),
        amount: round2(proceeds * rate),
        comment: f.description ?? '',
      });
      const taxes = parseNumber(f.taxes);
      if (taxes) {
        ops.push({
          ...ops[ops.length - 1],
          externalId: `${externalId}:taxes`,
          type: 'fee',
          rawType: 'Taxes',
          quantity: null,
          price: null,
          amount: round2(taxes * rate),
        });
      }
    }
    // Forex conversions are skipped, but their commission still leaves the account.
    const commission = parseNumber(f.ibcommission);
    if (commission && (isSecurity || category === 'CASH')) {
      const cur = f.ibcommissioncurrency?.toUpperCase();
      const feeRate = !cur || cur === f.currency?.toUpperCase() ? rate : rateOf(cur, day);
      ops.push({
        externalId,
        type: 'fee',
        rawType: 'Commission',
        time,
        symbol,
        name,
        quantity: null,
        price: null,
        amount: round2(commission * (Number.isFinite(feeRate) ? feeRate : rate)),
        comment: f.description ?? '',
      });
    }
  }

  for (const { f } of records.filter((r) => r.kind === 'cash')) {
    if (!DETAIL.has(f.levelofdetail?.toUpperCase() ?? '')) continue;
    const time = flexTime(f.datetime || f.date || f.settledate || f.reportdate);
    const raw = parseNumber(f.amount);
    const rate = rateOf(f.currency, time?.slice(0, 10) ?? '', f.fxratetobase);
    const rawType = f.type ?? '';
    if (!time || !Number.isFinite(raw) || !Number.isFinite(rate)) {
      if (rawType) unread.push(rawType);
      continue;
    }
    const amount = round2(raw * rate);
    const type = cashKind(rawType, amount);
    if (type === 'other') unknown.set(rawType, (unknown.get(rawType) ?? 0) + 1);
    const symbol = symbolFor(f);
    ops.push({
      externalId: f.transactionid
        ? `cash:${f.transactionid}`
        : id(time, rawType, symbol, amount, f.description),
      type,
      rawType,
      time,
      symbol,
      name: symbol ? f.description || null : null,
      quantity: null,
      price: null,
      amount,
      comment: f.description ?? '',
    });
  }

  for (const { f } of records.filter((r) => r.kind === 'corporate')) {
    if (!DETAIL.has(f.levelofdetail?.toUpperCase() ?? '')) continue;
    const text = `${f.actiondescription ?? ''} ${f.description ?? ''}`.trim();
    if (/^(FS|RS)$/i.test(f.type ?? '') || /\bsplit\b/i.test(text)) {
      const day = flexTime(f.datetime || f.reportdate)?.slice(0, 10);
      splits.add(`${symbolFor(f) ?? f.symbol ?? '?'}${day ? ` (${day})` : ''}`);
    } else actions.push(text || f.type || '?');
  }

  if (!ops.length) {
    throw new BrokerFormatError(
      'Raport Flex Query nie zawiera żadnych operacji. Sprawdź okres raportu (Period) i to, czy w sekcji Trades zaznaczone są Executions, i wgraj nowy plik.',
    );
  }

  const warnings: string[] = [];
  if (unread.length) {
    warnings.push(
      `Nie udało się odczytać wierszy: ${unread.length} (np. „${unread[0].slice(0, 80)}”). Ustaw w Flex Query format daty yyyyMMdd.`,
    );
  }
  if (skipped.size) {
    const list = [...skipped].map(([c, n]) => `${c === 'CASH' ? 'przewalutowania' : c} (${n})`).join(', ');
    warnings.push(
      `Pominąłem transakcje, których aplikacja nie liczy (liczy akcje, ETF-y i fundusze): ${list}. Prowizje od przewalutowań zapisałem jako opłaty.`,
    );
  }
  if (splits.size) {
    warnings.push(
      `Podziały akcji nie są zapisane jako operacje, bo aplikacja bierze je z notowań i sama przelicza liczbę akcji: ${[...splits].join(', ')}.`,
    );
  }
  if (actions.length) {
    warnings.push(
      `Pominąłem inne zdarzenia korporacyjne: ${actions.length} (np. „${actions[0].slice(0, 80)}”). Sprawdź liczbę akcji tych walorów i w razie potrzeby dodaj operację ręcznie.`,
    );
  }
  for (const [t, n] of unknown) {
    warnings.push(`Nieznany rodzaj operacji „${t}” (${n}). Zapisałem ją bez wpływu na wynik akcji.`);
  }

  return {
    account: [...accounts][0] ?? null,
    currency,
    currencyGuessed: !info,
    wrapper: null,
    ops: ops.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0)),
    warnings,
  };
}

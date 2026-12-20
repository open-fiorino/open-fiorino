import { catalystName } from './catalyst.js';
import { cleanIsin } from './isin.js';
import { fromYahoo } from './symbols.js';

export interface Found {
  symbol: string;
  name: string;
  exchange: string;
}

export interface History {
  currency: string;
  name: string | null;
  /** Share or fund; null when the source does not say. */
  kind?: 'stock' | 'fund' | 'bond' | null;
  /** Closes are percent of the nominal value, not money. */
  percent?: boolean;
  prices: { date: string; close: number }[];
  splits: { date: string; ratio: number }[];
  /** For one of today's shares, in `currency`, by the first day without the right to it. */
  dividends?: { date: string; amount: number }[];
}

/** Where daily closes come from. Closes must be adjusted for splits but not for dividends. */
export abstract class PriceSource {
  /** null: the source does not know the symbol. `isin` helps sources that ask by it. */
  abstract history(symbol: string, from: string, isin?: string | null): Promise<History | null>;
  /** Finds instruments by name or ticker. */
  abstract search(query: string): Promise<Found[]>;
}

export abstract class FxSource {
  /** Average rates in PLN for one unit of the currency. */
  abstract rates(currency: string, from: string, to: string): Promise<{ date: string; rate: number }[]>;
}

/** Monthly consumer price index for Poland: `YYYY-MM` and the index; any base year. */
export abstract class InflationSource {
  abstract months(): Promise<{ month: string; value: number }[]>;
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson<T>(
  url: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: T | null }> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(20_000) });
      if (res.status !== 429 && res.status < 500) {
        return { status: res.status, body: await res.json().catch(() => null) };
      }
      if (attempt >= 3) throw new Error(`HTTP ${res.status}`);
    } catch (e) {
      if (attempt >= 3) throw e;
    }
    await wait(1000 * 2 ** attempt);
  }
}

const KINDS: Record<string, 'stock' | 'fund'> = { EQUITY: 'stock', ETF: 'fund', MUTUALFUND: 'fund' };

interface YahooSearch {
  quotes?: { quoteType?: string; symbol: string; longname?: string; shortname?: string; exchDisp?: string }[];
}
interface YahooChart {
  chart?: {
    error?: { code?: string; description?: string };
    result?: YahooResult[];
  };
}
interface YahooResult {
  meta: {
    gmtoffset?: number;
    currency: string;
    longName?: string;
    shortName?: string;
    instrumentType: string;
  };
  timestamp?: number[];
  indicators?: { quote?: { close?: (number | null)[] }[] };
  events?: {
    dividends?: Record<string, { date: number; amount: number }>;
    splits?: Record<string, { date: number; numerator: number; denominator: number }>;
  };
}
interface NbpTable {
  rates?: { effectiveDate: string; mid: number }[];
}
interface EurostatData {
  dimension?: { time?: { category?: { index?: Record<string, number> } } };
  value?: Record<string, number>;
  size?: number[];
}

const DAY = 86_400;
/** Yahoo refuses hourly quotes older than 730 days. */
const HOURLY_DAYS = 725;

/** The last quote of every local day, and the times listed without one. */
function closesOf(r: YahooResult): { byDay: Map<string, number>; empty: number[] } {
  const offset = (r.meta.gmtoffset ?? 0) * 1000;
  const closes = r.indicators?.quote?.[0]?.close ?? [];
  const byDay = new Map<string, number>();
  const empty: number[] = [];
  (r.timestamp ?? []).forEach((t, i) => {
    const c = closes[i];
    if (typeof c === 'number' && c > 0) byDay.set(day(t * 1000 + offset), c);
    else empty.push(t);
  });
  return { byDay, empty };
}

/** Two dividends of one day, such as a usual and an extra one, are one. */
function dividendsOf(r: YahooResult, offset: number) {
  const byDay = new Map<string, number>();
  for (const d of Object.values(r.events?.dividends ?? {})) {
    if (!(d.amount > 0)) continue;
    const date = day(d.date * 1000 + offset);
    byDay.set(date, (byDay.get(date) ?? 0) + d.amount);
  }
  return [...byDay].map(([date, amount]) => ({ date, amount })).sort((a, b) => a.date.localeCompare(b.date));
}

export class YahooPrices extends PriceSource {
  async search(query: string): Promise<Found[]> {
    const { body } = await getJson<YahooSearch>(
      `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=10&newsCount=0`,
      { 'User-Agent': 'Mozilla/5.0' },
    );
    return (body?.quotes ?? []).flatMap((q) => {
      const symbol = ['EQUITY', 'ETF'].includes(q.quoteType ?? '') ? fromYahoo(q.symbol) : null;
      return symbol
        ? [{ symbol, name: q.longname ?? q.shortname ?? symbol, exchange: q.exchDisp ?? '' }]
        : [];
    });
  }

  private chart(symbol: string, from: number, to: number, interval: '1d' | '1h') {
    return getJson<YahooChart>(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${from}&period2=${to}&interval=${interval}&events=div,split`,
      { 'User-Agent': 'Mozilla/5.0' },
    );
  }

  /**
   * Yahoo sometimes lists a trading day without its close. The last hourly quote of that day
   * stands in for it; hourly quotes reach back two years. A failure leaves the days empty.
   */
  private async lastHourly(symbol: string, empty: number[]): Promise<Map<string, number>> {
    const now = Math.floor(Date.now() / 1000);
    const recent = empty.filter((t) => t > now - HOURLY_DAYS * DAY);
    if (!recent.length) return new Map();
    const { body } = await this.chart(
      symbol,
      Math.min(...recent) - DAY / 2,
      Math.min(Math.max(...recent) + DAY, now),
      '1h',
    ).catch(() => ({ body: null }));
    const r = body?.chart?.result?.[0];
    return r ? closesOf(r).byDay : new Map();
  }

  async history(symbol: string, from: string): Promise<History | null> {
    // A day earlier: where the exchange opens before midnight in UTC, a session starts the day before.
    const p1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000) - DAY;
    const p2 = Math.floor(Date.now() / 1000) + DAY;
    const { status, body } = await this.chart(symbol, p1, p2, '1d');
    const r = body?.chart?.result?.[0];
    if (!r) {
      if (status === 404 || body?.chart?.error?.code === 'Not Found') return null;
      throw new Error(body?.chart?.error?.description ?? `HTTP ${status}`);
    }
    const offset = (r.meta.gmtoffset ?? 0) * 1000;
    const { byDay, empty } = closesOf(r);
    if (byDay.size && empty.length) {
      const hourly = await this.lastHourly(symbol, empty);
      for (const t of empty) {
        const date = day(t * 1000 + offset);
        const close = hourly.get(date);
        if (close && !byDay.has(date)) byDay.set(date, close);
      }
    }
    if (!byDay.size) return null;
    return {
      currency: r.meta.currency,
      name: r.meta.longName ?? r.meta.shortName ?? null,
      kind: KINDS[r.meta.instrumentType] ?? null,
      prices: [...byDay]
        .map(([date, close]) => ({ date, close }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      splits: Object.values(r.events?.splits ?? {})
        .filter((s) => s.numerator > 0 && s.denominator > 0)
        .map((s) => ({ date: day(s.date * 1000 + offset), ratio: s.numerator / s.denominator }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      dividends: dividendsOf(r, offset),
    };
  }
}

interface GpwChart {
  data?: { t: number; c: number }[];
}

/** Said openly: the exchange's servers drop connections that pretend to be a browser. */
const AGENT = { 'User-Agent': 'Bilans/1.0' };
/** The exchange marks a day with its midnight in Warsaw; two hours later it is that day in UTC too. */
const WARSAW = 2 * 3600;

/**
 * Bonds from Catalyst, from the charts of the Warsaw Stock Exchange site: free, no key, by ISIN. Clean
 * prices (without accrued interest) in percent of the nominal value.
 */
export class CatalystPrices extends PriceSource {
  private readonly isins = new Map<string, string>();

  /** The public page of a listed bond says its ISIN; a redeemed bond has no such page any more. */
  private async isinOf(name: string): Promise<string | null> {
    const known = this.isins.get(name);
    if (known) return known;
    const res = await fetch(
      `https://gpwcatalyst.pl/o-instrumentach-instrument?nazwa=${encodeURIComponent(name)}`,
      { headers: AGENT, redirect: 'error', signal: AbortSignal.timeout(20_000) },
    );
    if (!res.ok) throw new Error(`Catalyst: HTTP ${res.status}`);
    const page = await res.text();
    const isin = (page.match(/\b[A-Z]{2}[A-Z0-9]{9}\d\b/g) ?? []).map(cleanIsin).find((x) => x) ?? null;
    if (isin) this.isins.set(name, isin);
    return isin;
  }

  /** A bond is found by its exact name only. */
  async search(query: string): Promise<Found[]> {
    const name = catalystName(`${query}.PL`);
    if (!name || !(await this.isinOf(name))) return [];
    return [{ symbol: `${name}.PL`, name, exchange: 'Catalyst' }];
  }

  async history(symbol: string, from: string, isin?: string | null): Promise<History | null> {
    const name = catalystName(symbol);
    const id = name && (cleanIsin(isin) ?? (await this.isinOf(name)));
    if (!id) return null;
    const req = JSON.stringify([{ isin: id, mode: 'RANGE', from, to: day(Date.now()) }]);
    const { status, body } = await getJson<GpwChart[]>(
      `https://www.gpw.pl/chart-json.php?req=${encodeURIComponent(req)}`,
      AGENT,
    );
    if (!Array.isArray(body)) throw new Error(`Catalyst: HTTP ${status}`);
    const byDay = new Map<string, number>();
    for (const p of body[0]?.data ?? []) if (p.c > 0) byDay.set(day((p.t + WARSAW) * 1000), p.c);
    if (!byDay.size) return null;
    return {
      currency: 'PLN',
      name,
      kind: 'bond',
      percent: true,
      prices: [...byDay]
        .map(([date, close]) => ({ date, close }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      splits: [],
    };
  }
}

/** Listed bonds from Catalyst, everything else from Yahoo Finance. */
export class MarketPrices extends PriceSource {
  private readonly yahoo = new YahooPrices();
  private readonly catalyst = new CatalystPrices();

  async search(query: string): Promise<Found[]> {
    if (!catalystName(`${query}.PL`)) return this.yahoo.search(query);
    return this.catalyst.search(query);
  }

  history(symbol: string, from: string, isin?: string | null): Promise<History | null> {
    return (catalystName(symbol) ? this.catalyst : this.yahoo).history(symbol, from, isin);
  }
}

/** National Bank of Poland, table A. One answer covers at most 367 days. */
export class NbpRates extends FxSource {
  async rates(currency: string, from: string, to: string) {
    const out: { date: string; rate: number }[] = [];
    // The code may come from an imported file; only a plain ISO code goes into the URL.
    if (!/^[A-Za-z]{3}$/.test(currency)) return out;
    for (let a = Date.parse(from); a <= Date.parse(to); a += 360 * 86_400_000) {
      const b = Math.min(a + 359 * 86_400_000, Date.parse(to));
      const { status, body } = await getJson<NbpTable>(
        `https://api.nbp.pl/api/exchangerates/rates/a/${currency.toLowerCase()}/${day(a)}/${day(b)}/?format=json`,
      );
      if (status === 404) continue;
      if (!body?.rates) throw new Error(`NBP ${currency}: HTTP ${status}`);
      for (const r of body.rates) out.push({ date: r.effectiveDate, rate: r.mid });
    }
    return out;
  }
}

/** Eurostat HICP for Poland, all items, index 2025=100. Free, no key. */
export class EurostatHicp extends InflationSource {
  async months() {
    const { status, body } = await getJson<EurostatData>(
      'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_minr?geo=PL&coicop18=TOTAL&unit=I25&format=JSON',
    );
    const time = body?.dimension?.time?.category?.index;
    const values = body?.value;
    const single = Array.isArray(body?.size) && body.size.slice(0, -1).every((n) => n === 1);
    if (!time || !values || !single) throw new Error(`Eurostat: HTTP ${status}`);
    return Object.entries(time)
      .map(([month, i]) => ({ month, value: values[String(i)] }))
      .filter((m) => /^\d{4}-\d{2}$/.test(m.month) && typeof m.value === 'number' && m.value > 0)
      .sort((a, b) => a.month.localeCompare(b.month));
  }
}

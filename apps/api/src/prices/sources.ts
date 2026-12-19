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
  kind?: 'stock' | 'fund' | null;
  prices: { date: string; close: number }[];
  splits: { date: string; ratio: number }[];
}

/** Where daily closes come from. Closes must be adjusted for splits but not for dividends. */
export abstract class PriceSource {
  /** null: the source does not know the symbol. */
  abstract history(symbol: string, from: string): Promise<History | null>;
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
    result?: {
      meta: {
        gmtoffset?: number;
        currency: string;
        longName?: string;
        shortName?: string;
        instrumentType: string;
      };
      timestamp?: number[];
      indicators?: { quote?: { close?: (number | null)[] }[] };
      events?: { splits?: Record<string, { date: number; numerator: number; denominator: number }> };
    }[];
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

  async history(symbol: string, from: string): Promise<History | null> {
    const p1 = Math.floor(Date.parse(`${from}T00:00:00Z`) / 1000) - 10 * 86_400;
    const p2 = Math.floor(Date.now() / 1000) + 86_400;
    const { status, body } = await getJson<YahooChart>(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=1d&events=split`,
      { 'User-Agent': 'Mozilla/5.0' },
    );
    const r = body?.chart?.result?.[0];
    if (!r) {
      if (status === 404 || body?.chart?.error?.code === 'Not Found') return null;
      throw new Error(body?.chart?.error?.description ?? `HTTP ${status}`);
    }
    const offset = (r.meta.gmtoffset ?? 0) * 1000;
    const closes: (number | null)[] = r.indicators?.quote?.[0]?.close ?? [];
    const byDay = new Map<string, number>();
    (r.timestamp ?? []).forEach((t: number, i: number) => {
      const c = closes[i];
      if (typeof c === 'number' && c > 0) byDay.set(day(t * 1000 + offset), c);
    });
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
    };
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

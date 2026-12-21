import { type Dividend, sharesSince, type Split } from './merge.js';
import { fromSource, marketCurrency, toSource } from './symbols.js';
import { type Found, type History, type Known, NotInPlan, PriceSource, Rest } from './source.js';

interface Eod {
  date: string;
  close: number;
}
interface EodSplit {
  date: string;
  split: string;
}
interface EodDividend {
  date: string;
  /** For one of today's shares, in `currency`, which may differ from the one of the quotes. */
  value: number;
  currency?: string | null;
}
interface EodFound {
  Code: string;
  Exchange: string;
  Name?: string | null;
  Type?: string | null;
  Currency?: string | null;
}

const KINDS: Record<string, 'stock' | 'fund'> = {
  'common stock': 'stock',
  'preferred stock': 'stock',
  etf: 'fund',
  fund: 'fund',
};
/** Pence under the name the rest of the app uses. */
const currencyOf = (c: string | null | undefined) => (c === 'GBX' ? 'GBp' : c || null);
const DAY = 86_400_000;
/** A close that moved by more than this since the day before may be a split the source has just learnt of. */
const JUMP = 0.2;

const ratioOf = (text: string) => {
  const [after, before] = text.split('/').map(Number);
  return after && before && after > 0 && before > 0 ? after / before : null;
};

/**
 * EODHD (eodhd.com) with the administrator's own key. Every question costs one of the calls of the plan, so a share is
 * asked for its new days alone, splits and dividends come once a week, and nothing is asked twice in a row. Closes are
 * as traded; splits are applied here, as `adjusted_close` counts dividends too.
 */
export class EodhdPrices extends PriceSource {
  override readonly id = 'eodhd';
  override readonly label = 'EODHD';
  override readonly every = 24;
  override readonly retry = 180;

  constructor(
    private readonly key: string,
    private readonly base = 'https://eodhd.com',
    private readonly now: () => number = Date.now,
  ) {
    super();
  }

  /** Errors say the kind alone: the key is in the address, and the answer may repeat it. */
  private async ask<T>(path: string, query: Record<string, string> = {}): Promise<T[] | null> {
    const url = new URL(`/api/${path}`, this.base);
    url.search = new URLSearchParams({ ...query, fmt: 'json', api_token: this.key }).toString();
    let res: Response;
    try {
      res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new Error(`EODHD: ${e instanceof Error ? e.name : 'no answer'}`);
    }
    if (res.status === 404) return null;
    if (res.status === 403) throw new NotInPlan();
    if (res.status === 402) {
      // The day of the plan starts at midnight GMT.
      const midnight = (Math.floor(this.now() / DAY) + 1) * DAY;
      throw new Rest('the calls of the day are used up', midnight + 5 * 60_000);
    }
    if (res.status === 429) {
      const seconds = Number(res.headers.get('retry-after')) || 60;
      throw new Rest('too many calls a minute', this.now() + Math.min(seconds, 3600) * 1000);
    }
    if (res.status === 401)
      throw new Rest('it does not take the key; check PRICE_API_KEY', this.now() + 6 * 3_600_000);
    if (!res.ok) throw new Error(`EODHD: HTTP ${res.status}`);
    const body: unknown = await res.json().catch(() => null);
    if (!Array.isArray(body)) throw new Error('EODHD: an answer that is not a list');
    return body as T[];
  }

  async search(query: string): Promise<Found[]> {
    const found = await this.ask<EodFound>(`search/${encodeURIComponent(query)}`, { limit: '15' });
    return (found ?? []).flatMap((f) => {
      const symbol = KINDS[f.Type?.toLowerCase() ?? ''] && fromSource('eodhd', `${f.Code}.${f.Exchange}`);
      return symbol ? [{ symbol, name: f.Name || symbol, exchange: f.Exchange }] : [];
    });
  }

  async history(symbol: string, from: string, _isin?: string | null, known?: Known): Promise<History | null> {
    const path = encodeURIComponent(symbol);
    const covered = !!known?.last && known.source === 'eodhd' && !!known.from && known.from <= from;
    const rows = await this.ask<Eod>(`eod/${path}`, { from: covered ? known.last!.date : from });
    if (!rows || (!rows.length && !covered)) return null;
    const traded = rows.filter((r) => r.close > 0);

    let splits: Split[] | undefined;
    let dividends: EodDividend[] | undefined;
    if (!covered || known.eventsDue || jumped(traded, known)) {
      splits = (await this.ask<EodSplit>(`splits/${path}`, { from }))?.flatMap((s) => {
        const ratio = ratioOf(s.split);
        return ratio ? [{ date: s.date, ratio }] : [];
      });
      dividends = (await this.ask<EodDividend>(`div/${path}`, { from })) ?? undefined;
    }
    // The quotes do not say their currency, so the first time somebody else does.
    const said = covered && known.currency ? null : await this.about(symbol);
    const currency =
      (covered && known.currency) || said?.currency || marketCurrency(fromSource('eodhd', symbol) ?? '');
    if (!currency) return null;
    return {
      source: 'eodhd',
      currency,
      name: said?.name ?? null,
      kind: said?.kind ?? null,
      prices: traded.map((r) => ({
        date: r.date,
        close: r.close / sharesSince(splits ?? known?.splits ?? [], r.date),
      })),
      splits,
      dividends: dividends && inCurrency(dividends, currency),
    };
  }

  private async about(symbol: string) {
    const at = symbol.lastIndexOf('.');
    const [code, exchange] = [symbol.slice(0, at), symbol.slice(at + 1)];
    const found = await this.ask<EodFound>(`search/${encodeURIComponent(code)}`, { limit: '50', exchange });
    const hit = found?.find((f) => f.Code === code && f.Exchange === exchange);
    return (
      hit && {
        currency: currencyOf(hit.Currency),
        name: hit.Name || null,
        kind: KINDS[hit.Type?.toLowerCase() ?? ''] ?? null,
      }
    );
  }

  override symbolOf(ours: string) {
    return toSource('eodhd', ours);
  }
}

function jumped(rows: Eod[], known: Known): boolean {
  // The last stored day is asked for again, to compare it and to start the line of moves.
  let before = known.last!.close;
  return rows.some((r) => {
    const moved = Math.abs(r.close / before - 1) > JUMP;
    before = r.close;
    return moved;
  });
}

/** Quotes in pence have dividends in pounds. One in quite another currency is left out: nothing here knows its rate. */
function inCurrency(list: EodDividend[], quotes: string): Dividend[] {
  const byDay = new Map<string, number>();
  for (const d of list) {
    const paid = currencyOf(d.currency) ?? quotes;
    const times = paid === quotes ? 1 : paid === 'GBP' && quotes === 'GBp' ? 100 : 0;
    if (d.value > 0 && times) byDay.set(d.date, (byDay.get(d.date) ?? 0) + d.value * times);
  }
  return [...byDay].map(([date, amount]) => ({ date, amount })).sort((a, b) => a.date.localeCompare(b.date));
}

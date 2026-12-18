import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Db } from '../db/db.service.js';
import { FxSource, InflationSource, PriceSource } from './sources.js';
import { toYahoo } from './symbols.js';

/** Pence, cents and agorot: quoted in hundredths of the currency. */
const MINOR: Record<string, string> = { GBp: 'GBP', GBX: 'GBP', ZAc: 'ZAR', ILA: 'ILS' };
export const majorOf = (c: string) => MINOR[c] ?? c;
export const unitOf = (c: string) => (MINOR[c] ? 0.01 : 1);

const HOURS = 3_600_000;
const today = () => new Date().toISOString().slice(0, 10);
const daysBefore = (d: string, n: number) =>
  new Date(Date.parse(d) - n * 86_400_000).toISOString().slice(0, 10);

@Injectable()
export class PriceSync implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Prices');
  private running: Promise<void> | null = null;
  private again = false;
  private timer?: NodeJS.Timeout;
  private inflationAt = 0;

  constructor(
    private readonly db: Db,
    private readonly prices: PriceSource,
    private readonly fx: FxSource,
    private readonly inflation: InflationSource,
  ) {}

  onApplicationBootstrap() {
    void this.run();
    this.timer = setInterval(() => void this.run(), 3 * HOURS);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  get busy() {
    return this.running !== null;
  }

  /** Fetches whatever is new or older than a few hours. Calls made meanwhile cause one more pass. */
  run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        await this.pass().catch((e) => this.log.error(e));
      } while (this.again);
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async pass() {
    const due = await this.db.query<{ id: number; symbol: string; yahoo: string | null; from: string }>(
      `SELECT i.id, i.symbol, i.yahoo_symbol AS yahoo, min(o.time)::date AS "from"
       FROM instruments i JOIN broker_ops o ON o.instrument_id = i.id AND o.type IN ('buy', 'sell')
       GROUP BY i.id
       HAVING i.price_status = 'pending' OR i.synced_at IS NULL
           OR i.synced_at < now() - CASE WHEN i.price_status = 'missing' THEN interval '7 days'
                                         WHEN i.price_status = 'error' THEN interval '15 minutes'
                                         ELSE interval '6 hours' END
           OR i.prices_from > min(o.time)::date
       ORDER BY i.price_status = 'pending' DESC, i.id`,
    );
    for (const i of due) await this.syncInstrument(i);
    await this.syncFx();
    await this.syncInflation();
  }

  /** Once a day; a failed attempt keeps what is stored and tries again on the next pass. */
  private async syncInflation() {
    if (Date.now() - this.inflationAt < 24 * HOURS) return;
    try {
      const months = await this.inflation.months();
      if (!months.length) throw new Error('no months');
      await this.db.tx(async (q) => {
        await q.query('DELETE FROM price_index');
        await q.query('INSERT INTO price_index SELECT * FROM unnest($1::text[], $2::float8[])', [
          months.map((m) => m.month),
          months.map((m) => m.value),
        ]);
      });
      this.inflationAt = Date.now();
      this.log.log(`inflation: ${months.length} months up to ${months.at(-1)!.month}`);
    } catch (e) {
      this.log.warn(`inflation: ${(e as Error).message}`);
    }
  }

  private async syncInstrument(i: { id: number; symbol: string; yahoo: string | null; from: string }) {
    const symbol = i.yahoo ?? toYahoo(i.symbol);
    const status = (s: string) =>
      this.db.query(
        `UPDATE instruments SET price_status = $2, synced_at = now(), prices_from = $3
         WHERE id = $1 AND yahoo_symbol IS NOT DISTINCT FROM $4`,
        [i.id, s, i.from, i.yahoo],
      );
    try {
      const h = symbol ? await this.prices.history(symbol, i.from) : null;
      if (!h) {
        this.log.warn(`no prices for ${i.symbol} (${symbol ?? 'unknown market'})`);
        await status('missing');
        return;
      }
      await this.db.tx(async (q) => {
        await q.query('DELETE FROM prices WHERE instrument_id = $1', [i.id]);
        await q.query('DELETE FROM splits WHERE instrument_id = $1', [i.id]);
        await q.query('INSERT INTO prices SELECT $1, * FROM unnest($2::date[], $3::float8[])', [
          i.id,
          h.prices.map((p) => p.date),
          h.prices.map((p) => p.close),
        ]);
        await q.query(
          'INSERT INTO splits SELECT $1, * FROM unnest($2::date[], $3::float8[]) ON CONFLICT DO NOTHING',
          [i.id, h.splits.map((s) => s.date), h.splits.map((s) => s.ratio)],
        );
        await q.query(
          'UPDATE instruments SET currency = $2, name = CASE WHEN name = symbol THEN coalesce($3, name) ELSE name END WHERE id = $1',
          [i.id, h.currency, h.name],
        );
      });
      await status('ok');
      this.log.log(`${i.symbol}: ${h.prices.length} days, ${h.splits.length} splits`);
    } catch (e) {
      this.log.warn(`${i.symbol}: ${(e as Error).message}`);
      await status('error');
    }
  }

  private async syncFx() {
    const need = await this.db.query<{ currency: string; from: string }>(
      `SELECT currency, min(d)::date AS "from" FROM (
         SELECT i.currency, o.time AS d FROM broker_ops o JOIN instruments i ON i.id = o.instrument_id
         UNION ALL
         SELECT a.currency, o.time FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
       ) x WHERE currency IS NOT NULL GROUP BY currency`,
    );
    const from = new Map<string, string>();
    for (const n of need) {
      const c = majorOf(n.currency);
      if (c !== 'PLN' && n.from < (from.get(c) ?? '9')) from.set(c, n.from);
    }
    for (const [c, first] of from)
      await this.ensureFx(c, first).catch((e) => this.log.warn(`${c}: ${e.message}`));
  }

  /** Makes sure rates cover `from`..today, fetching only the missing ends. */
  async ensureFx(currency: string, from: string): Promise<void> {
    if (currency === 'PLN') return;
    const start = daysBefore(from, 14);
    const have = await this.db.one<{ a: string | null; b: string | null }>(
      'SELECT min(date) AS a, max(date) AS b FROM fx_rates WHERE currency = $1',
      [currency],
    );
    const ranges: [string, string][] = [];
    if (!have?.a || !have.b) ranges.push([start, today()]);
    else {
      // Rates start with table A in 2002 and skip free days, hence the slack.
      if (have.a > daysBefore(from, 4) && have.a > '2002-01-10') ranges.push([start, daysBefore(have.a, 1)]);
      if (have.b < today()) ranges.push([daysBefore(have.b, -1), today()]);
    }
    for (const [a, b] of ranges) {
      const rates = await this.fx.rates(currency, a < '2002-01-02' ? '2002-01-02' : a, b);
      await this.db.query(
        'INSERT INTO fx_rates SELECT $1, * FROM unnest($2::date[], $3::float8[]) ON CONFLICT DO NOTHING',
        [currency, rates.map((r) => r.date), rates.map((r) => r.rate)],
      );
    }
  }

  async rateOn(currency: string, date: string): Promise<number> {
    if (currency === 'PLN') return 1;
    await this.ensureFx(currency, date);
    const row = await this.db.one<{ rate: number }>(
      'SELECT rate FROM fx_rates WHERE currency = $1 AND date <= $2 ORDER BY date DESC LIMIT 1',
      [currency, date],
    );
    if (!row) throw new Error(`Brak kursu NBP dla ${currency} na dzień ${date}.`);
    return row.rate;
  }
}

import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Db } from '../db/db.service.js';
import { FxSource, InflationSource, PriceSource } from './sources.js';
import { RATE_SOURCES, type RateSource, SharedRates, wiborOn } from './shared-rates.js';
import { toYahoo } from './symbols.js';

import { majorOf } from './currency.js';
import { addDays, today } from '../common/dates.js';
import { logLine } from '../common/log.js';
import { tr } from '../i18n/texts.js';

const HOURS = 3_600_000;
/**
 * Days of quotes before a trade: what charts show of the time that led to it, and so how far back quotes are fetched.
 * With fewer, a longer chart would tell that somebody else on the server had the share earlier.
 */
export const LEAD_DAYS = 45;
/** Every share has at least a year of dividends, for the estimate of the next one, whenever somebody bought it. */
const DIVIDEND_DAYS = 370;

/** The fund the portfolio is compared with when the household has not picked one. */
export const DEFAULT_BENCHMARK = 'VWCE.DE';
/**
 * SQL: each instrument whose prices some home uses, with the day of its first operation there (`which`: a condition
 * on `o`). A home may take the prices of another instrument, `source_id`. The first operation is read from the start
 * of an index: going through the operations of everybody takes seconds on a large server.
 */
const firstUses = (which: string) => `
  SELECT i.id, f.time AS "from" FROM instruments i CROSS JOIN LATERAL (
    SELECT o.time FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
    WHERE o.instrument_id = i.id AND ${which} AND NOT EXISTS (
      SELECT 1 FROM instrument_notes n
      WHERE n.household_id = a.household_id AND n.instrument_id = i.id AND n.source_id IS NOT NULL)
    ORDER BY o.time LIMIT 1) f
  UNION ALL
  SELECT n.source_id, min(o.time) FROM instrument_notes n
  JOIN broker_accounts a ON a.household_id = n.household_id
  JOIN broker_ops o ON o.account_id = a.id AND o.instrument_id = n.instrument_id AND ${which}
  WHERE n.source_id IS NOT NULL GROUP BY 1`;
const TRADES = `o.type IN ('buy', 'sell')`;
/** Ids of every fund some household compares with, the default included. */
const BENCHMARKS = `SELECT coalesce(n.source_id, p.benchmark_id) AS id FROM portfolio_plans p
  LEFT JOIN instrument_notes n ON n.household_id = p.household_id AND n.instrument_id = p.benchmark_id
  WHERE p.benchmark_id IS NOT NULL
  UNION SELECT id FROM instruments WHERE symbol = '${DEFAULT_BENCHMARK}'`;

interface Due {
  id: number;
  symbol: string;
  yahoo: string | null;
  isin: string | null;
  from: string;
}

@Injectable()
export class PriceSync implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Prices');
  private running: Promise<void> | null = null;
  private again = false;
  private timer?: NodeJS.Timeout;
  private inflationAt = 0;
  private readonly ratesAt = new Map<RateSource, number>();
  private ratesRunning = false;

  constructor(
    private readonly db: Db,
    private readonly prices: PriceSource,
    private readonly fx: FxSource,
    private readonly inflation: InflationSource,
    private readonly shared: SharedRates,
  ) {}

  onApplicationBootstrap() {
    const pass = () => {
      void this.run();
      void this.syncSharedRates();
    };
    pass();
    this.timer = setInterval(pass, 3 * HOURS);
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
        await this.pass().catch((e) => this.log.error(logLine`pass: ${e}`));
      } while (this.again);
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async pass() {
    const due = await this.db.query<Due>(
      `WITH traded AS (${firstUses(TRADES)}), used AS (
         SELECT id, least("from"::date - ${LEAD_DAYS}, current_date - ${DIVIDEND_DAYS}) AS "from" FROM traded
         UNION ALL
         SELECT b.id, (SELECT min("from")::date - ${LEAD_DAYS} FROM traded) FROM (${BENCHMARKS}) b
       )
       SELECT i.id, i.symbol, i.yahoo_symbol AS yahoo, min(u."from") AS "from", i.isin
       FROM instruments i JOIN used u ON u.id = i.id AND u."from" IS NOT NULL
       WHERE i.symbol NOT LIKE '%@%'
       GROUP BY i.id
       HAVING i.price_status = 'pending' OR i.synced_at IS NULL
           OR i.synced_at < now() - CASE WHEN i.price_status = 'missing' THEN interval '7 days'
                                         WHEN i.price_status = 'error' THEN interval '15 minutes'
                                         ELSE interval '6 hours' END
           OR i.prices_from > min(u."from")
       ORDER BY i.price_status = 'pending' DESC, i.id`,
    );
    for (const i of due) await this.syncInstrument(i);
    await this.syncFx();
    await this.syncInflation();
  }

  /**
   * Once a day each; a source that fails keeps what is stored and is asked again on the next pass. Apart from prices,
   * so that an office that does not answer never makes the screens wait.
   */
  private async syncSharedRates() {
    if (this.ratesRunning) return;
    this.ratesRunning = true;
    for (const source of RATE_SOURCES) {
      if (Date.now() - (this.ratesAt.get(source) ?? 0) < 24 * HOURS) continue;
      if (source === 'wibor' && !wiborOn()) continue;
      try {
        const rates = await this.shared.read(source);
        await this.db.query(
          `INSERT INTO shared_rates (kind, since, rate) SELECT * FROM unnest($1::text[], $2::date[], $3::float8[])
           ON CONFLICT (kind, since) DO UPDATE SET rate = excluded.rate`,
          [rates.map((r) => r.kind), rates.map((r) => r.since), rates.map((r) => r.rate)],
        );
        this.ratesAt.set(source, Date.now());
      } catch (e) {
        this.log.warn(logLine`rates of ${source}: ${e}`);
      }
    }
    this.ratesRunning = false;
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
      this.log.log(logLine`inflation: ${months.length} months up to ${months.at(-1)!.month}`);
    } catch (e) {
      this.log.warn(logLine`inflation: ${e}`);
    }
  }

  private async syncInstrument(i: Due) {
    const symbol = i.yahoo ?? toYahoo(i.symbol);
    const status = (s: string) =>
      this.db.query(
        `UPDATE instruments SET price_status = $2, synced_at = now(), prices_from = $3
         WHERE id = $1 AND yahoo_symbol IS NOT DISTINCT FROM $4`,
        [i.id, s, i.from, i.yahoo],
      );
    try {
      const h = symbol ? await this.prices.history(symbol, i.from, i.isin) : null;
      if (!h) {
        this.log.warn(logLine`no prices for ${i.symbol} (${symbol ?? 'unknown market'})`);
        await status('missing');
        return;
      }
      await this.db.tx(async (q) => {
        await q.query('DELETE FROM prices WHERE instrument_id = $1', [i.id]);
        await q.query('DELETE FROM splits WHERE instrument_id = $1', [i.id]);
        await q.query('DELETE FROM dividends WHERE instrument_id = $1', [i.id]);
        await q.query('INSERT INTO prices SELECT $1, * FROM unnest($2::date[], $3::float8[])', [
          i.id,
          h.prices.map((p) => p.date),
          h.prices.map((p) => p.close),
        ]);
        await q.query(
          'INSERT INTO splits SELECT $1, * FROM unnest($2::date[], $3::float8[]) ON CONFLICT DO NOTHING',
          [i.id, h.splits.map((s) => s.date), h.splits.map((s) => s.ratio)],
        );
        const paid = h.dividends ?? [];
        await q.query('INSERT INTO dividends SELECT $1, * FROM unnest($2::date[], $3::float8[])', [
          i.id,
          paid.map((d) => d.date),
          paid.map((d) => d.amount),
        ]);
        await q.query(
          `UPDATE instruments SET currency = $2, kind = coalesce($4, kind), percent = $5,
                  name = CASE WHEN name = symbol THEN coalesce($3, name) ELSE name END WHERE id = $1`,
          [i.id, h.currency, h.name, h.kind ?? null, h.percent ?? false],
        );
      });
      await status('ok');
      this.log.log(logLine`${i.symbol}: ${h.prices.length} days, ${h.splits.length} splits`);
    } catch (e) {
      this.log.warn(logLine`${i.symbol}: ${e}`);
      await status('error');
    }
  }

  private async syncFx() {
    const need = await this.db.query<{ currency: string; from: string }>(
      `WITH accounts AS (
         SELECT a.currency, f.time AS d FROM broker_accounts a
         CROSS JOIN LATERAL (SELECT o.time FROM broker_ops o WHERE o.account_id = a.id ORDER BY o.time LIMIT 1) f
       )
       SELECT currency, min(d)::date - ${LEAD_DAYS} AS "from" FROM (
         SELECT i.currency, u."from" AS d FROM (${firstUses('true')}) u JOIN instruments i ON i.id = u.id
         UNION ALL
         -- Prices borrowed from an instrument without a currency: a home counts in that of its own one.
         SELECT i.currency, min(o.time) FROM instrument_notes n
         JOIN instruments s ON s.id = n.source_id AND s.currency IS NULL
         JOIN instruments i ON i.id = n.instrument_id
         JOIN broker_accounts a ON a.household_id = n.household_id
         JOIN broker_ops o ON o.account_id = a.id AND o.instrument_id = i.id GROUP BY 1
         UNION ALL
         SELECT currency, d FROM accounts
         UNION ALL
         SELECT i.currency, (SELECT min(d) FROM accounts) FROM instruments i WHERE i.id IN (${BENCHMARKS})
         UNION ALL
         SELECT a.currency, f.date FROM bank_accounts a
         CROSS JOIN LATERAL (SELECT t.date FROM bank_tx t WHERE t.account_id = a.id ORDER BY t.date LIMIT 1) f
         WHERE a.currency <> 'PLN'
       ) x WHERE currency IS NOT NULL AND d IS NOT NULL GROUP BY currency`,
    );
    const from = new Map<string, string>();
    for (const n of need) {
      const c = majorOf(n.currency);
      if (c !== 'PLN' && n.from < (from.get(c) ?? '9')) from.set(c, n.from);
    }
    for (const [c, first] of from)
      await this.ensureFx(c, first).catch((e) => this.log.warn(logLine`${c}: ${e}`));
  }

  /** Makes sure rates cover `from`..today, fetching only the missing ends. */
  async ensureFx(currency: string, from: string): Promise<void> {
    if (currency === 'PLN') return;
    const start = addDays(from, -14);
    const have = await this.db.one<{ a: string | null; b: string | null }>(
      'SELECT min(date) AS a, max(date) AS b FROM fx_rates WHERE currency = $1',
      [currency],
    );
    const ranges: [string, string][] = [];
    if (!have?.a || !have.b) ranges.push([start, today()]);
    else {
      // Rates start with table A in 2002 and skip free days, hence the slack.
      if (have.a > addDays(from, -4) && have.a > '2002-01-10') ranges.push([start, addDays(have.a, -1)]);
      if (have.b < today()) ranges.push([addDays(have.b, 1), today()]);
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
    if (!row) throw new Error(tr('prices.noNbpRate', { currency, date }));
    return row.rate;
  }
}

import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Db } from '../db/db.service.js';
import { nominalOf } from './catalyst.js';
import { FxSource, InflationSource, PriceSource } from './sources.js';
import { SavingRates } from './saving-rates.js';
import { toYahoo } from './symbols.js';

import { majorOf } from './currency.js';
import { addDays, today } from '../common/dates.js';
import { logLine } from '../common/log.js';
import { tr } from '../i18n/texts.js';

const HOURS = 3_600_000;

/** The fund the portfolio is compared with when the household has not picked one. */
export const DEFAULT_BENCHMARK = 'VWCE.DE';
/** Ids of every fund some household compares with, the default included. */
const BENCHMARKS = `SELECT benchmark_id AS id FROM portfolio_plans WHERE benchmark_id IS NOT NULL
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
  private readonly ratesAt = { deposit: 0, bond: 0 };

  constructor(
    private readonly db: Db,
    private readonly prices: PriceSource,
    private readonly fx: FxSource,
    private readonly inflation: InflationSource,
    private readonly saving: SavingRates,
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
        await this.pass().catch((e) => this.log.error(logLine`pass: ${e}`));
      } while (this.again);
    })().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async pass() {
    const due = await this.db.query<Due>(
      `WITH used AS (
         SELECT instrument_id AS id, min(time)::date AS "from" FROM broker_ops
         WHERE type IN ('buy', 'sell') GROUP BY 1
         UNION ALL
         SELECT b.id, (SELECT min(time)::date FROM broker_ops WHERE type IN ('buy', 'sell')) FROM (${BENCHMARKS}) b
       )
       SELECT i.id, i.symbol, i.yahoo_symbol AS yahoo, min(u."from") AS "from",
              (SELECT min(s.isin) FROM isin_symbols s WHERE s.symbol = i.symbol) AS isin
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
    await this.syncSavingRates();
  }

  /** Once a day each; a source that fails keeps what is stored, with the month it was for. */
  private async syncSavingRates() {
    for (const kind of ['deposit', 'bond'] as const) {
      if (Date.now() - this.ratesAt[kind] < 24 * HOURS) continue;
      try {
        const r = await this.saving.read(kind);
        await this.db.query(
          `INSERT INTO market_rates (kind, rate, month) VALUES ($1, $2, $3)
           ON CONFLICT (kind) DO UPDATE SET rate = excluded.rate, month = excluded.month`,
          [kind, r.rate, r.month],
        );
        this.ratesAt[kind] = Date.now();
      } catch (e) {
        this.log.warn(logLine`saving rates: ${e}`);
      }
    }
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
      const unit = h.percent ? (await this.nominal(i.id)) / 100 : 1;
      await this.db.tx(async (q) => {
        await q.query('DELETE FROM prices WHERE instrument_id = $1', [i.id]);
        await q.query('DELETE FROM splits WHERE instrument_id = $1', [i.id]);
        await q.query('INSERT INTO prices SELECT $1, * FROM unnest($2::date[], $3::float8[])', [
          i.id,
          h.prices.map((p) => p.date),
          h.prices.map((p) => p.close * unit),
        ]);
        await q.query(
          'INSERT INTO splits SELECT $1, * FROM unnest($2::date[], $3::float8[]) ON CONFLICT DO NOTHING',
          [i.id, h.splits.map((s) => s.date), h.splits.map((s) => s.ratio)],
        );
        await q.query(
          `UPDATE instruments SET currency = $2, kind = coalesce($4, kind),
                  name = CASE WHEN name = symbol THEN coalesce($3, name) ELSE name END WHERE id = $1`,
          [i.id, h.currency, h.name, h.kind ?? null],
        );
      });
      await status('ok');
      this.log.log(logLine`${i.symbol}: ${h.prices.length} days, ${h.splits.length} splits`);
    } catch (e) {
      this.log.warn(logLine`${i.symbol}: ${e}`);
      await status('error');
    }
  }

  /** Nominal value of a listed bond, told by what was paid for one. */
  private async nominal(id: number): Promise<number> {
    const row = await this.db.one<{ price: number | null }>(
      `SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY price)::float8 AS price FROM broker_ops
       WHERE instrument_id = $1 AND type IN ('buy', 'sell') AND price > 0`,
      [id],
    );
    return nominalOf(row?.price);
  }

  private async syncFx() {
    const need = await this.db.query<{ currency: string; from: string }>(
      `SELECT currency, min(d)::date AS "from" FROM (
         SELECT i.currency, o.time AS d FROM broker_ops o JOIN instruments i ON i.id = o.instrument_id
         UNION ALL
         SELECT a.currency, o.time FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
         UNION ALL
         SELECT i.currency, (SELECT min(time) FROM broker_ops) FROM instruments i WHERE i.id IN (${BENCHMARKS})
         UNION ALL
         SELECT a.currency, t.date FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id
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

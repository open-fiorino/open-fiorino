import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { Db } from '../db/db.service.js';
import { catalystName } from './catalyst.js';
import { chosenSource } from './choice.js';
import { type Close, type Dividend, merge, type Split } from './merge.js';
import { type History, type Known, NotInPlan, PriceSource, Rest } from './source.js';
import { FxSource, HousePriceSource, InflationSource } from './sources.js';
import { RATE_SOURCES, type RateSource, SharedRates, wiborOn } from './shared-rates.js';
import { fromSource, type SourceId } from './symbols.js';
import { sha } from '../auth/tokens.js';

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
  /** A symbol picked by hand, the way the source `symbolOf` writes it. */
  picked: string | null;
  symbolOf: SourceId | null;
  isin: string | null;
  from: string;
  status: string;
  source: string | null;
  pricesFrom: string | null;
  currency: string | null;
  eventsDue: boolean;
}

const TABLE_OF: Record<string, string> = { close: 'prices', ratio: 'splits', amount: 'dividends' };
/** Listed on Catalyst, so asked for there whatever the source of shares. */
const isBond = (i: Pick<Due, 'symbol' | 'picked'>) => catalystName(i.picked ?? i.symbol) !== null;

@Injectable()
export class PriceSync implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Prices');
  private running: Promise<void> | null = null;
  private again = false;
  private timer?: NodeJS.Timeout;
  private wake?: NodeJS.Timeout;
  /** No question about a share before this time: the limit of the source is used up. */
  private restUntil = 0;
  private inflationAt = 0;
  private housesAt = 0;
  private readonly ratesAt = new Map<RateSource, number>();
  private ratesRunning = false;

  constructor(
    private readonly db: Db,
    private readonly prices: PriceSource,
    private readonly fx: FxSource,
    private readonly inflation: InflationSource,
    private readonly shared: SharedRates,
    private readonly houses: HousePriceSource,
  ) {}

  onApplicationBootstrap() {
    if (this.prices.id === 'off')
      this.log.log('share prices are off (PRICE_SOURCE); people may type them in');
    if (this.prices.id === 'yahoo')
      this.log.warn(
        'share prices come from Yahoo Finance, whose terms do not allow collecting them automatically; see docs/prices.md',
      );
    const pass = () => {
      void this.run();
      void this.syncSharedRates();
    };
    pass();
    this.timer = setInterval(pass, 3 * HOURS);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
    clearTimeout(this.wake);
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
    const { id: source, every, retry } = this.prices;
    if (source !== 'off') {
      // The source has been switched on since.
      await this.db.query(`UPDATE instruments SET price_status = 'pending' WHERE price_status = 'off'`);
      await this.keyChanged();
    }
    const due = await this.db.query<Due>(
      `WITH traded AS (${firstUses(TRADES)}), used AS (
         SELECT id, least("from"::date - ${LEAD_DAYS}, current_date - ${DIVIDEND_DAYS}) AS "from" FROM traded
         UNION ALL
         SELECT b.id, (SELECT min("from")::date - ${LEAD_DAYS} FROM traded) FROM (${BENCHMARKS}) b
       )
       SELECT i.id, i.symbol, i.source_symbol AS picked, i.symbol_of AS "symbolOf", min(u."from") AS "from", i.isin,
              i.price_status AS status, i.price_source AS source, i.prices_from AS "pricesFrom", i.currency,
              i.events_at IS NULL OR i.events_at < now() - interval '7 days' AS "eventsDue"
       FROM instruments i JOIN used u ON u.id = i.id AND u."from" IS NOT NULL
       WHERE i.symbol NOT LIKE '%@%' AND i.price_status <> 'off'
       GROUP BY i.id
       HAVING i.price_status IN ('pending', 'waiting') OR i.synced_at IS NULL
           OR i.synced_at < now() - CASE WHEN i.price_status IN ('missing', 'plan') THEN interval '7 days'
                                         WHEN i.price_status = 'error' THEN make_interval(mins => $2)
                                         ELSE make_interval(hours => $1) END
           OR i.price_status = 'ok' AND i.prices_from > min(u."from")
           -- Another source since: its first answer takes over, share by share.
           OR i.price_status = 'ok' AND i.price_source IS DISTINCT FROM $3 AND i.price_source <> 'gpw'
       ORDER BY i.price_status = 'pending' DESC, i.synced_at NULLS FIRST, i.id`,
      [every, retry, source],
    );
    await this.syncAll(due);
    await this.syncFx();
    await this.syncInflation();
    await this.syncHousePrices();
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

  /** Once a day, like inflation; a failed attempt keeps what is stored, so homes keep their last estimate. */
  private async syncHousePrices() {
    if (Date.now() - this.housesAt < 24 * HOURS) return;
    try {
      const quarters = await this.houses.quarters();
      await this.db.tx(async (q) => {
        await q.query('DELETE FROM house_prices');
        await q.query('INSERT INTO house_prices SELECT * FROM unnest($1::text[], $2::float8[])', [
          quarters.map((x) => x.quarter),
          quarters.map((x) => x.value),
        ]);
      });
      this.housesAt = Date.now();
      this.log.log(logLine`house prices: ${quarters.length} quarters up to ${quarters.at(-1)!.quarter}`);
    } catch (e) {
      this.log.warn(logLine`house prices: ${e}`);
    }
  }

  /** Another key may have another plan: what the last one did not cover is asked for again. Only its hash is kept. */
  private async keyChanged() {
    const { key } = chosenSource();
    if (!key) return;
    const [row] = await this.db.query<{ old: string | null }>(
      `WITH old AS (SELECT value FROM server_facts WHERE name = 'price_key'), now AS (
         INSERT INTO server_facts VALUES ('price_key', $1) ON CONFLICT (name) DO UPDATE SET value = excluded.value)
       SELECT (SELECT value FROM old) AS old`,
      [sha(key)],
    );
    if (row?.old && row.old !== sha(key))
      await this.db.query(`UPDATE instruments SET price_status = 'pending' WHERE price_status = 'plan'`);
  }

  /** One by one. A used-up limit ends the questions about shares until it renews; bonds have a source of their own. */
  private async syncAll(due: Due[]) {
    for (const i of due) {
      const bond = isBond(i);
      if (!bond && this.prices.id === 'off') {
        // Stored prices stay, and a share without any is not one whose prices are on their way.
        if (i.status !== 'ok') await this.mark(i, 'off');
        continue;
      }
      if (!bond && Date.now() < this.restUntil) {
        if (i.status === 'pending') await this.mark(i, 'waiting');
        continue;
      }
      try {
        await this.syncInstrument(i, bond);
      } catch (e) {
        if (!(e instanceof Rest)) throw e;
        this.log.warn(
          logLine`${this.prices.label}: ${e.message}; asked again after ${new Date(e.until).toISOString()}`,
        );
        this.restUntil = e.until;
        clearTimeout(this.wake);
        this.wake = setTimeout(() => void this.run(), Math.max(1000, e.until - Date.now()));
        if (i.status === 'pending') await this.mark(i, 'waiting');
      }
    }
  }

  /** Without the time of a question, as nobody was asked. */
  private mark(i: Due, status: 'off' | 'waiting') {
    return this.db.query('UPDATE instruments SET price_status = $2 WHERE id = $1', [i.id, status]);
  }

  /** The way the source in use writes it, also for one picked by hand while another source was in use. */
  private symbolOf(i: Due): string | null {
    if (!i.picked) return this.prices.symbolOf(i.symbol);
    if (!i.symbolOf || i.symbolOf === this.prices.id) return i.picked;
    const ours = fromSource(i.symbolOf, i.picked);
    return ours && this.prices.symbolOf(ours);
  }

  private async syncInstrument(i: Due, bond: boolean) {
    const symbol = bond ? (i.picked ?? i.symbol) : this.symbolOf(i);
    const status = (s: string) =>
      this.db.query(
        `UPDATE instruments SET price_status = $2, synced_at = now(), prices_from = CASE WHEN $2 = 'ok' THEN $3 ELSE prices_from END
         WHERE id = $1 AND source_symbol IS NOT DISTINCT FROM $4`,
        [i.id, s, i.from, i.picked],
      );
    try {
      const known = await this.known(i);
      const h = symbol ? await this.prices.history(symbol, i.from, i.isin, known) : null;
      if (!h) {
        this.log.warn(logLine`no prices for ${i.symbol} (${symbol ?? 'unknown market'})`);
        await status('missing');
        return;
      }
      const days = await this.keep(i, h);
      await status('ok');
      this.log.log(logLine`${i.symbol}: ${h.prices.length} days fetched, ${days} new or changed`);
    } catch (e) {
      if (e instanceof Rest) throw e;
      if (e instanceof NotInPlan) {
        this.log.warn(logLine`the plan of ${this.prices.label} does not cover ${i.symbol}`);
        await status('plan');
        return;
      }
      this.log.warn(logLine`${i.symbol}: ${e}`);
      await status('error');
    }
  }

  private async known(i: Due): Promise<Known> {
    const [splits, last] = await Promise.all([
      this.db.query<Split>('SELECT date, ratio FROM splits WHERE instrument_id = $1 ORDER BY date', [i.id]),
      this.db.query<Close>(
        'SELECT date, close FROM prices WHERE instrument_id = $1 ORDER BY date DESC LIMIT 1',
        [i.id],
      ),
    ]);
    const { source, pricesFrom: from, currency, eventsDue } = i;
    return { source, from, currency, eventsDue, splits, last: last[0] ?? null };
  }

  /** Stores what is new; nothing stored goes away. Returns how many days were written. */
  private keep(i: Due, h: History): Promise<number> {
    return this.db.tx(async (q) => {
      const read = <T>(what: string) =>
        q.query<T>(`SELECT date, ${what} FROM ${TABLE_OF[what]!} WHERE instrument_id = $1 ORDER BY date`, [
          i.id,
        ]);
      const stored = {
        currency: i.currency,
        prices: await read<Close>('close'),
        splits: await read<Split>('ratio'),
        dividends: await read<Dividend>('amount'),
      };
      const next = merge(stored, h);
      const before = new Map(stored.prices.map((p) => [p.date, p.close]));
      const changed = next.prices.filter((p) => before.get(p.date) !== p.close);
      // Only quotes in another currency take the old days away.
      if (next.prices.length < before.size)
        await q.query('DELETE FROM prices WHERE instrument_id = $1', [i.id]);
      const days = next.prices.length < before.size ? next.prices : changed;
      await q.query(
        `INSERT INTO prices SELECT $1, * FROM unnest($2::date[], $3::float8[])
         ON CONFLICT (instrument_id, date) DO UPDATE SET close = excluded.close`,
        [i.id, days.map((p) => p.date), days.map((p) => p.close)],
      );
      await q.query('DELETE FROM splits WHERE instrument_id = $1', [i.id]);
      await q.query('INSERT INTO splits SELECT $1, * FROM unnest($2::date[], $3::float8[])', [
        i.id,
        next.splits.map((s) => s.date),
        next.splits.map((s) => s.ratio),
      ]);
      await q.query('DELETE FROM dividends WHERE instrument_id = $1', [i.id]);
      await q.query('INSERT INTO dividends SELECT $1, * FROM unnest($2::date[], $3::float8[])', [
        i.id,
        next.dividends.map((d) => d.date),
        next.dividends.map((d) => d.amount),
      ]);
      await q.query(
        `UPDATE instruments SET currency = $2, kind = coalesce($4, kind), percent = $5, price_source = $6,
                events_at = CASE WHEN $7 THEN now() ELSE events_at END,
                name = CASE WHEN name = symbol OR name LIKE '=%' THEN coalesce($3, name) ELSE name END WHERE id = $1`,
        [i.id, h.currency, h.name, h.kind ?? null, h.percent ?? false, h.source, h.splits !== undefined],
      );
      return days.length;
    });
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
         SELECT currency, min(date) FROM typed_prices GROUP BY 1
         UNION ALL
         SELECT i.currency, (SELECT min(d) FROM accounts) FROM instruments i WHERE i.id IN (${BENCHMARKS})
         UNION ALL
         SELECT a.currency, f.date FROM bank_accounts a
         CROSS JOIN LATERAL (SELECT t.date FROM bank_tx t WHERE t.account_id = a.id ORDER BY t.date LIMIT 1) f
         WHERE a.currency <> 'PLN'
         UNION ALL
         SELECT currency, min(start_on) FROM deposits WHERE currency <> 'PLN' GROUP BY 1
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

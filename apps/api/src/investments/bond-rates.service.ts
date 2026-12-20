import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { addDays, today } from '../common/dates.js';
import { logLine } from '../common/log.js';
import { Db } from '../db/db.service.js';
import { BondTables } from './bond-tables.js';
import { learnRates, missingRates, parseBondSymbol } from './bonds.js';

const HOURS = 3_600_000;
/** Tables come out some days before their period starts. */
const AHEAD = 5;

/**
 * Rates of treasury bonds that are newer than the ones in the code. With `BOND_TABLES=on` it looks for the tables of
 * bonds somebody holds, and only while one is missing; it is off unless switched on, as it asks another server.
 */
@Injectable()
export class BondRates implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly log = new Logger('Bonds');
  private readonly on = process.env['BOND_TABLES'] === 'on';
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly db: Db,
    private readonly tables: BondTables,
  ) {}

  /** What was read before counts also after it is switched off. */
  async onApplicationBootstrap() {
    learnRates(await this.db.query('SELECT series, period, rate FROM bond_rates'));
    if (!this.on) return;
    void this.look();
    this.timer = setInterval(() => void this.look(), 6 * HOURS);
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  /** Reads the missing tables of held bonds; a failure waits for the next time. */
  async look(): Promise<void> {
    if (!this.on || this.running) return;
    this.running = true;
    try {
      const held = await this.db.query<{ symbol: string }>(
        `SELECT DISTINCT i.symbol FROM instruments i JOIN broker_ops o ON o.instrument_id = i.id
         WHERE i.kind = 'bond' AND i.symbol LIKE '%@%' ORDER BY 1`,
      );
      const wanted = missingRates(
        held.flatMap((h) => parseBondSymbol(h.symbol)?.series ?? []),
        addDays(today(), AHEAD),
      );
      if (!wanted.length) return;
      const found = await this.tables.read(wanted);
      if (!found.length) return;
      await this.db.query(
        `INSERT INTO bond_rates (series, period, rate) SELECT * FROM unnest($1::text[], $2::int[], $3::float8[])
         ON CONFLICT DO NOTHING`,
        [found.map((f) => f.series), found.map((f) => f.period), found.map((f) => f.rate)],
      );
      learnRates(found);
      this.log.log(logLine`${found.length} new interest tables`);
    } catch (e) {
      this.log.warn(logLine`${e}`);
    } finally {
      this.running = false;
    }
  }
}

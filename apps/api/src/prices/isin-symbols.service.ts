import { Injectable, Logger } from '@nestjs/common';
import { Db } from '../db/db.service.js';
import { catalystName } from './catalyst.js';
import { cleanIsin, knownIsin, pickFound } from './isin.js';
import { PriceSource } from './sources.js';
import { logLine } from '../common/log.js';

/** Remote lookups per call, so one big file does not keep the import waiting. */
const MAX_LOOKUPS = 10;

@Injectable()
export class IsinSymbols {
  private readonly log = new Logger('Isin');

  constructor(
    private readonly db: Db,
    private readonly prices: PriceSource,
  ) {}

  /**
   * Our symbol for each ISIN: the table in code, then what the price source said earlier, then the price
   * source itself (only the ISIN is sent). `market` is the one the broker's own symbol points at.
   * A listed bond keeps the broker's name, which is the name on the exchange; its ISIN is remembered,
   * because Catalyst prices are asked for by it.
   */
  async resolve(
    items: { isin: string; symbol?: string; market: string | null }[],
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const asked = new Map<string, string | null>();
    for (const i of items) {
      const isin = cleanIsin(i.isin);
      if (!isin || asked.has(isin) || out.has(isin)) continue;
      const bond = catalystName(i.symbol ?? '');
      if (bond) {
        out.set(isin, `${bond}.PL`);
        await this.rememberBond(isin, `${bond}.PL`);
        continue;
      }
      const known = knownIsin(isin);
      if (known) out.set(isin, known);
      else asked.set(isin, i.market);
    }
    if (!asked.size) return out;
    const stored = await this.db.query<{ isin: string; symbol: string | null }>(
      `SELECT isin, symbol FROM isin_symbols
       WHERE isin = ANY($1) AND (symbol IS NOT NULL OR checked_at > now() - interval '30 days')`,
      [[...asked.keys()]],
    );
    for (const s of stored) {
      if (s.symbol) out.set(s.isin, s.symbol);
      asked.delete(s.isin);
    }
    for (const [isin, market] of [...asked].slice(0, MAX_LOOKUPS)) {
      let symbol: string | null;
      try {
        symbol = pickFound(await this.prices.search(isin), market);
      } catch (e) {
        this.log.warn(logLine`${isin}: ${e}`);
        break;
      }
      await this.db.query(
        `INSERT INTO isin_symbols (isin, symbol) VALUES ($1, $2)
         ON CONFLICT (isin) DO UPDATE SET symbol = excluded.symbol, checked_at = now()`,
        [isin, symbol],
      );
      if (symbol) out.set(isin, symbol);
    }
    return out;
  }

  private async rememberBond(isin: string, symbol: string) {
    await this.db.query(
      `INSERT INTO isin_symbols (isin, symbol) VALUES ($1, $2)
       ON CONFLICT (isin) DO UPDATE SET symbol = excluded.symbol, checked_at = now()`,
      [isin, symbol],
    );
    await this.db.query(
      "UPDATE instruments SET price_status = 'pending' WHERE symbol = $1 AND price_status = 'missing'",
      [symbol],
    );
  }
}

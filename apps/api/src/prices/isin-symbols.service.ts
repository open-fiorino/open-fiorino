import { Injectable, Logger } from '@nestjs/common';
import { Db } from '../db/db.service.js';
import { catalystName } from './catalyst.js';
import { cleanIsin, knownIsin, pickFound } from './isin.js';
import { PriceSource } from './source.js';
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
   * Our symbol for each ISIN: the name of a listed bond in the file, then what the household's files said earlier,
   * the table in code, what the price source said earlier, and the price source itself (only the ISIN is sent).
   * `market` is the one the broker's own symbol points at. What a file says stays with its household; the shared
   * table holds only answers of the price source.
   */
  async resolve(
    householdId: number,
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
        continue;
      }
      asked.set(isin, i.market);
    }
    if (!asked.size) return out;
    const own = await this.db.query<{ isin: string; symbol: string }>(
      `SELECT s.isin, i.symbol FROM instrument_notes n JOIN instruments s ON s.id = n.source_id
       JOIN instruments i ON i.id = n.instrument_id
       WHERE n.household_id = $1 AND s.isin = ANY($2) ORDER BY i.id`,
      [householdId, [...asked.keys()]],
    );
    for (const o of own) out.set(o.isin, o.symbol);
    for (const isin of asked.keys()) {
      const known = out.get(isin) ?? knownIsin(isin);
      if (!known) continue;
      out.set(isin, known);
      asked.delete(isin);
    }
    // Without a source nobody can say, and an empty answer must not be kept for a month.
    if (!asked.size || this.prices.id === 'off') return out;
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
}

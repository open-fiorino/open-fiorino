import { Injectable } from '@nestjs/common';
import { Db } from '../db/db.service.js';
import { majorOf, unitOf } from './currency.js';

/** NBP rates of one currency, dates ascending. */
export interface RateTable {
  dates: string[];
  rates: number[];
}

/**
 * PLN per one unit on `date`: the table of that day or the latest before it (weekends and holidays have none);
 * null before the first stored table, or with `clamp` the first table's. The SQL function `fx_rate` applies
 * the same rule to bank transactions.
 */
export function rateOn(t: RateTable | undefined, date: string, clamp = false): number | null {
  if (!t?.dates.length || (t.dates[0] > date && !clamp)) return null;
  let lo = 0;
  let hi = t.dates.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t.dates[mid] <= date) lo = mid;
    else hi = mid - 1;
  }
  return t.rates[lo];
}

/** PLN per one unit of `currency` (minor units allowed) on a day; null when no rate is stored yet. */
export type PlnRate = (currency: string, date: string) => number | null;

/** Stored NBP rates for bank and investments alike. */
@Injectable()
export class FxRates {
  constructor(private readonly db: Db) {}

  async load(currencies: string[], clamp = false): Promise<PlnRate> {
    const need = [...new Set(currencies.map(majorOf))].filter((c) => c !== 'PLN');
    const rows = await this.db.query<{ currency: string; dates: string[]; rates: number[] }>(
      `SELECT currency, array_agg(date::text ORDER BY date) AS dates, array_agg(rate ORDER BY date) AS rates
       FROM fx_rates WHERE currency = ANY($1) GROUP BY 1`,
      [need],
    );
    const tables = new Map(rows.map((r) => [r.currency.trim(), r]));
    return (currency, date) => {
      const major = majorOf(currency);
      if (major === 'PLN') return unitOf(currency);
      const rate = rateOn(tables.get(major), date, clamp);
      return rate === null ? null : rate * unitOf(currency);
    };
  }
}

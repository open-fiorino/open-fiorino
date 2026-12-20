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
  if (!t?.dates.length) return null;
  const i = lastTable(t.dates, date);
  return i >= 0 ? t.rates[i] : clamp ? t.rates[0] : null;
}

/** Index of the last date on `date` (strictly before it with `before`); -1 when there is none. */
export function lastTable(dates: string[], date: string, before = false): number {
  let lo = -1;
  let hi = dates.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (before ? dates[mid] < date : dates[mid] <= date) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** PLN per one unit of `currency` (minor units allowed) on a day; null when no rate is stored yet. */
export type PlnRate = (currency: string, date: string) => number | null;

/** Stored NBP rates for bank and investments alike. */
@Injectable()
export class FxRates {
  constructor(private readonly db: Db) {}

  /** The stored tables of the major currencies behind `currencies`, PLN left out. */
  async tables(currencies: string[]): Promise<Map<string, RateTable>> {
    const need = [...new Set(currencies.map(majorOf))].filter((c) => c !== 'PLN');
    if (!need.length) return new Map();
    // Thousands of days: one text split here is read many times faster than an array.
    const rows = await this.db.query<{ currency: string; dates: string; rates: string }>(
      `SELECT currency, string_agg(date::text, ',' ORDER BY date) AS dates,
              string_agg(rate::text, ',' ORDER BY date) AS rates FROM fx_rates WHERE currency = ANY($1) GROUP BY 1`,
      [need],
    );
    return new Map(
      rows.map((r) => [
        r.currency.trim(),
        { dates: r.dates.split(','), rates: r.rates.split(',').map(Number) },
      ]),
    );
  }

  async load(currencies: string[], clamp = false): Promise<PlnRate> {
    const tables = await this.tables(currencies);
    return (currency, date) => {
      const major = majorOf(currency);
      if (major === 'PLN') return unitOf(currency);
      const rate = rateOn(tables.get(major), date, clamp);
      return rate === null ? null : rate * unitOf(currency);
    };
  }
}

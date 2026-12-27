import { addDays, addMonths, today } from '../common/dates.js';
import { catalystName } from './catalyst.js';
import { cleanIsin } from './isin.js';
import { type RateSource, type SharedRate, SharedRates } from './shared-rates.js';
import { type Found, type History, PriceSource } from './source.js';
import { FxSource, HousePriceSource, InflationSource } from './sources.js';
import { quarterOf } from '../things/engine.js';

/** Offline, repeatable sources for end-to-end tests: FAKE_PRICES=1. */
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
};

/** A price that swings between 60 and 140 with a two-year period, counted from 2015. */
export const fakeClose = (date: string) =>
  100 + 40 * Math.sin(((Date.parse(date) - Date.parse('2015-01-01')) / 86_400_000 / 730) * 2 * Math.PI);

/**
 * PZU.PL pays 5 zł every 10 June, a share from DIV… listed in Warsaw 2 zł the same day, and one from DIV… in the USA
 * 0.50 USD every quarter.
 */
function fakeDividends(symbol: string, from: string): { date: string; amount: number }[] {
  const warsaw = symbol.endsWith('.WA');
  if (symbol !== 'PZU.WA' && !symbol.startsWith('DIV')) return [];
  const out: { date: string; amount: number }[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(today().slice(0, 4)); y++)
    for (const month of warsaw ? ['06'] : ['03', '06', '09', '12'])
      out.push({ date: `${y}-${month}-10`, amount: symbol === 'PZU.WA' ? 5 : warsaw ? 2 : 0.5 });
  return out.filter((d) => d.date >= from && d.date <= today());
}

export class FakePrices extends PriceSource {
  async search(query: string): Promise<Found[]> {
    if (cleanIsin(query)) return [];
    return [{ symbol: `${query.toUpperCase().slice(0, 3)}.PL`, name: `${query} (test)`, exchange: 'Warsaw' }];
  }

  async history(symbol: string, from: string): Promise<History | null> {
    if (symbol.startsWith('BRAK')) return null;
    if (symbol.startsWith('AWARIA')) throw new Error('the source is down');
    const bond = catalystName(symbol);
    if (bond) {
      const prices = days(from, today()).map((date) => ({ date, close: 101 }));
      return { source: 'gpw', currency: 'PLN', name: bond, kind: 'bond', percent: true, prices, splits: [] };
    }
    return {
      source: 'yahoo',
      currency: symbol.endsWith('.WA') ? 'PLN' : symbol.includes('.') ? 'EUR' : 'USD',
      name: `${symbol} (test)`,
      kind: /^(ETF|VWCE|SWDA|IWDA|EIMI)/.test(symbol) ? 'fund' : 'stock',
      prices: days(from, today()).map((date) => ({ date, close: fakeClose(date) })),
      splits: [],
      dividends: fakeDividends(symbol, from),
    };
  }
}

/** 4 zł on weekdays; CZK never has a rate, to show what happens without one. */
export class FakeFx extends FxSource {
  async rates(currency: string, from: string, to: string) {
    if (currency === 'CZK') return [];
    return days(from, to).map((date) => ({ date, rate: 4 }));
  }
}

/**
 * 3% on deposits and 6.01% on new home loans two months ago, 5.35% on this month's bonds, WIBOR of the month before,
 * and a reference rate that went from 5.75% to 4% on the first of July and to 3.75% forty days ago.
 */
export class FakeSharedRates extends SharedRates {
  async read(source: RateSource): Promise<SharedRate[]> {
    const month = (n: number) => addMonths(`${today().slice(0, 7)}-01`, n);
    const year = Number(today().slice(0, 4)) - 1;
    switch (source) {
      case 'bond':
        return [{ kind: 'bond', rate: 5.35, since: month(0) }];
      case 'deposit':
        return [{ kind: 'deposit', rate: 3, since: month(-2) }];
      case 'homeLoan':
        return [{ kind: 'home_loan', rate: 6.01, since: month(-2) }];
      case 'wibor':
        return [
          { kind: 'wibor_1m', rate: 3.79, since: month(-1) },
          { kind: 'wibor_3m', rate: 3.9, since: month(-1) },
          { kind: 'wibor_6m', rate: 3.98, since: month(-1) },
        ];
      case 'nbp':
        return [
          { kind: 'nbp_ref', rate: 24, since: '1998-02-26' },
          { kind: 'nbp_ref', rate: 5.75, since: '2023-10-05' },
          { kind: 'nbp_ref', rate: 4, since: `${year}-07-01` },
          { kind: 'nbp_ref', rate: 3.75, since: addDays(today(), -40) },
        ];
    }
  }
}

/** Prices up 0.5% a month from 2015 to the month before this one. */
export class FakeInflation extends InflationSource {
  async months() {
    const out: { month: string; value: number }[] = [];
    const end = today().slice(0, 7);
    for (let d = new Date(Date.UTC(2015, 0, 1)); ; d.setUTCMonth(d.getUTCMonth() + 1)) {
      const month = d.toISOString().slice(0, 7);
      if (month >= end) return out;
      out.push({ month, value: 100 * 1.005 ** out.length });
    }
  }
}

/** Home prices up 2% a quarter from 2015, published up to two quarters before this one. */
export class FakeHousePrices extends HousePriceSource {
  async quarters() {
    const out: { quarter: string; value: number }[] = [];
    const now = quarterOf(today());
    const last = `${Number(now.slice(0, 4)) - (now.endsWith('Q1') || now.endsWith('Q2') ? 1 : 0)}-Q${((Number(now.slice(6)) + 1) % 4) + 1}`;
    for (let y = 2015; ; y++) {
      for (let q = 1; q <= 4; q++) {
        const quarter = `${y}-Q${q}`;
        if (quarter > last) return out;
        out.push({ quarter, value: Math.round(100 * 1.02 ** out.length * 100) / 100 });
      }
    }
  }
}

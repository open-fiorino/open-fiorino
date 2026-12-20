import { addMonths, today } from '../common/dates.js';
import { catalystName } from './catalyst.js';
import { cleanIsin } from './isin.js';
import { type SavingRate, SavingRates } from './saving-rates.js';
import { type Found, FxSource, type History, InflationSource, PriceSource } from './sources.js';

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
      return { currency: 'PLN', name: bond, kind: 'bond', percent: true, prices, splits: [] };
    }
    return {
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

/** 3% on deposits two months ago, 5.35% on this month's bonds. */
export class FakeSavingRates extends SavingRates {
  async read(kind: SavingRate['kind']): Promise<SavingRate> {
    const month = today().slice(0, 7);
    return kind === 'bond'
      ? { kind, rate: 5.35, month }
      : { kind, rate: 3, month: addMonths(`${month}-01`, -2).slice(0, 7) };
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

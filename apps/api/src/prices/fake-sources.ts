import { type Found, FxSource, type History, PriceSource } from './sources.js';

/** Offline, repeatable sources for end-to-end tests: FAKE_PRICES=1. */
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() % 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
};
const today = () => new Date().toISOString().slice(0, 10);

/** A price that swings between 60 and 140 with a two-year period, counted from 2015. */
export const fakeClose = (date: string) =>
  100 + 40 * Math.sin(((Date.parse(date) - Date.parse('2015-01-01')) / 86_400_000 / 730) * 2 * Math.PI);

export class FakePrices extends PriceSource {
  async search(query: string): Promise<Found[]> {
    return [{ symbol: `${query.toUpperCase().slice(0, 3)}.PL`, name: `${query} (test)`, exchange: 'Warsaw' }];
  }

  async history(symbol: string, from: string): Promise<History | null> {
    if (symbol.startsWith('BRAK')) return null;
    return {
      currency: symbol.endsWith('.WA') ? 'PLN' : symbol.includes('.') ? 'EUR' : 'USD',
      name: `${symbol} (test)`,
      prices: days(from, today()).map((date) => ({ date, close: fakeClose(date) })),
      splits: [],
    };
  }
}

export class FakeFx extends FxSource {
  async rates(_currency: string, from: string, to: string) {
    return days(from, to).map((date) => ({ date, rate: 4 }));
  }
}

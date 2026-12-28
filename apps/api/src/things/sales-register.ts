import { addDays, today } from '../common/dates.js';
import { PAGE, type RegisterSale, salesIn, salesQuery, type Square } from './sales.js';

/** The register of prices is asked only when the owner of the server switches it on. */
export const salesRegisterOn = () => process.env['SALES_REGISTER'] === 'on';

/** Sales of flats in a square from a day on, as the register gives them. */
export abstract class SalesRegister {
  abstract sales(square: Square, since: string): Promise<RegisterSale[]>;
}

/** Pages read at most: more than ten thousand rows in two square kilometres is not a list of flats. */
const MAX_PAGES = 10;

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'OpenFiorino/1.0' },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/** The national service of the register of prices at the Head Office of Geodesy and Cartography: public, no key. */
export class GeoportalSales extends SalesRegister {
  constructor(private readonly read: (url: string) => Promise<string> = fetchText) {
    super();
  }

  async sales(square: Square, since: string): Promise<RegisterSale[]> {
    const out: RegisterSale[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const rows = salesIn(await this.read(salesQuery(square, since, page * PAGE)));
      out.push(...rows);
      if (rows.length < PAGE) break;
    }
    return out;
  }
}

/**
 * Invented sales for tests, FAKE_PRICES=1. By the east of the square: west of 300 km the register does not answer,
 * east of 750 km it has three flats; elsewhere about 12,000 zł per m², more in a larger square.
 */
export class FakeSalesRegister extends SalesRegister {
  async sales(square: Square, since: string): Promise<RegisterSale[]> {
    if (square.east < 300_000) throw new Error('the register is down');
    const count = square.east > 750_000 ? 3 : square.half / 10;
    const rows: RegisterSale[] = [];
    for (let i = 0; i < count; i++) {
      const area = 30 + ((i * 7) % 60);
      rows.push({
        id: String(i),
        deal: `fake|${i}`,
        flat: `flat ${i}`,
        kind: 'nieruchomoscLokalowa',
        use: i % 10 === 9 ? 'garaz' : 'mieszkalna',
        trade: 'wolnyRynek',
        market: 'rynekWtorny',
        share: '1/1',
        date: addDays(today(), -((i * 13) % 700) - 20),
        area,
        price: Math.round(area * (10_000 + ((i * 37) % 40) * 100)),
        dealPrice: null,
      });
    }
    return rows.filter((r) => r.date >= since);
  }
}

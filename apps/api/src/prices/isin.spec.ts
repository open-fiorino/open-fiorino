import { describe, expect, it } from 'vitest';
import type { Db } from '../db/db.service.js';
import { IsinSymbols } from './isin-symbols.service.js';
import { cleanIsin, knownIsin, pickFound, isinOf } from './isin.js';
import { type Found, PriceSource } from './sources.js';

describe('isin', () => {
  it('accepts only ISINs with a valid check digit', () => {
    expect(cleanIsin(' plpkn0000018 ')).toBe('PLPKN0000018');
    expect(cleanIsin('LU2237380790')).toBe('LU2237380790');
    expect(cleanIsin('US0378331005')).toBe('US0378331005');
    expect(cleanIsin('PLPKN0000019')).toBeNull();
    expect(cleanIsin('ORLEN')).toBeNull();
    expect(cleanIsin(null)).toBeNull();
  });

  it('knows the largest Warsaw shares without asking anyone', () => {
    expect(knownIsin('PLPKN0000018')).toBe('PKN.PL');
    expect(knownIsin('PLXXXX000017')).toBeNull();
  });

  it('prefers the hit on the market of the broker symbol', () => {
    const found = (...s: string[]): Found[] => s.map((symbol) => ({ symbol, name: symbol, exchange: '' }));
    expect(pickFound(found('AAPL.DE', 'AAPL.US'), 'US')).toBe('AAPL.US');
    expect(pickFound(found('ALE.PL'), 'LU')).toBe('ALE.PL');
    expect(pickFound([], 'PL')).toBeNull();
    expect(pickFound(found('AAPL.DE', 'AAPL.US'), null)).toBe('AAPL.DE');
  });
});

describe('IsinSymbols', () => {
  class Source extends PriceSource {
    asked: string[] = [];
    constructor(private readonly hits: Record<string, string | Error>) {
      super();
    }
    async history() {
      return null;
    }
    async search(q: string): Promise<Found[]> {
      this.asked.push(q);
      const hit = this.hits[q];
      if (hit instanceof Error) throw hit;
      return hit ? [{ symbol: hit, name: hit, exchange: '' }] : [];
    }
  }
  const db = (stored: Record<string, string | null>, own: Record<string, string> = {}) => {
    const saved: unknown[][] = [];
    const query = async (sql: string, params: unknown[]) => {
      if (sql.startsWith('SELECT')) {
        const known = sql.includes('instrument_notes') ? own : stored;
        return (params.at(-1) as string[])
          .filter((i) => i in known)
          .map((isin) => ({ isin, symbol: known[isin] }));
      }
      saved.push(params);
      return [];
    };
    return { db: { query } as unknown as Db, saved };
  };

  it('takes the table, then what is stored, then asks the source with the ISIN alone', async () => {
    const { db: d, saved } = db({ US0378331005: 'AAPL.US', DE0007164600: null });
    const source = new Source({ IE00BK5BQT80: 'VWCE.DE' });
    const out = await new IsinSymbols(d, source).resolve(1, [
      { isin: 'PLPKN0000018', market: 'PL' },
      { isin: 'US0378331005', market: 'US' },
      { isin: 'DE0007164600', market: 'DE' },
      { isin: 'IE00BK5BQT80', market: 'IE' },
      { isin: 'GB0002634946', market: 'UK' },
      { isin: 'not an isin', market: 'PL' },
    ]);
    expect(Object.fromEntries(out)).toEqual({
      PLPKN0000018: 'PKN.PL',
      US0378331005: 'AAPL.US',
      IE00BK5BQT80: 'VWCE.DE',
    });
    expect(source.asked).toEqual(['IE00BK5BQT80', 'GB0002634946']);
    expect(saved).toEqual([
      ['IE00BK5BQT80', 'VWCE.DE'],
      ['GB0002634946', null],
    ]);
  });

  it('takes what the files of the household said before the shared answers', async () => {
    const { db: d, saved } = db({ PLNIEZN00014: 'OTHER.PL' }, { PLNIEZN00014: 'ABC0628.PL' });
    const source = new Source({});
    const out = await new IsinSymbols(d, source).resolve(1, [{ isin: 'PLNIEZN00014', market: 'PL' }]);
    expect([...out]).toEqual([['PLNIEZN00014', 'ABC0628.PL']]);
    expect([source.asked, saved]).toEqual([[], []]);
  });

  it('stops asking after an error and remembers nothing for it', async () => {
    const { db: d, saved } = db({});
    const source = new Source({ IE00BK5BQT80: new Error('down') });
    const out = await new IsinSymbols(d, source).resolve(1, [
      { isin: 'IE00BK5BQT80', market: 'IE' },
      { isin: 'GB0002634946', market: 'UK' },
    ]);
    expect(out.size).toBe(0);
    expect(source.asked).toEqual(['IE00BK5BQT80']);
    expect(saved).toEqual([]);
  });
});

describe('isinOf', () => {
  it('knows the largest Warsaw shares and nothing else', () => {
    expect(isinOf('PZU.PL')).toBe('PLPZU0000011');
    expect(isinOf('XYZ.PL')).toBeNull();
  });
});

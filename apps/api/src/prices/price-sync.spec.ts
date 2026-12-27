import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/db.service.js';
import { FakeFx, FakeHousePrices, FakeInflation, FakePrices, FakeSharedRates } from './fake-sources.js';
import { PriceSync } from './price-sync.service.js';
import type { RateSource } from './shared-rates.js';

const HOUR = 3_600_000;

describe('the public rates of the server', () => {
  let sync: PriceSync;
  let down: RateSource[];
  let asked: RateSource[];
  let stored: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('WIBOR_RATES', '');
    [down, asked, stored] = [[], [], []];
    const query = async (sql: string, params: unknown[] = []) => {
      if (sql.includes('INSERT INTO shared_rates')) stored.push(...(params[0] as string[]));
      else expect(sql).not.toMatch(/(DELETE|UPDATE|INSERT)[\s\S]*shared_rates/);
      return [];
    };
    const db = { query, tx: async (work: (q: object) => unknown) => work({ query }) } as unknown as Db;
    const rates = new FakeSharedRates();
    const source = {
      read: async (s: RateSource) => {
        asked.push(s);
        if (down.includes(s)) throw new Error('HTTP 503');
        return rates.read(s);
      },
    };
    sync = new PriceSync(
      db,
      new FakePrices(),
      new FakeFx(),
      new FakeInflation(),
      source,
      new FakeHousePrices(),
    );
  });
  afterEach(() => {
    sync.onApplicationShutdown();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('are asked once a day; one that fails leaves the rest and what is stored, and is asked again in three hours', async () => {
    down = ['nbp', 'homeLoan'];
    sync.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toEqual(['deposit', 'bond', 'homeLoan', 'nbp']);
    expect(stored).toEqual(['deposit', 'bond']);

    down = [];
    asked.length = 0;
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(asked).toEqual(['homeLoan', 'nbp']);
    expect(new Set(stored)).toEqual(new Set(['deposit', 'bond', 'home_loan', 'nbp_ref']));
    asked.length = 0;
    await vi.advanceTimersByTimeAsync(18 * HOUR);
    expect(asked).toEqual([]);
    await vi.advanceTimersByTimeAsync(3 * HOUR);
    expect(asked).toEqual(['deposit', 'bond']);
  });

  it('take in WIBOR only when it is switched on', async () => {
    vi.stubEnv('WIBOR_RATES', 'on');
    sync.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(asked).toContain('wibor');
    expect(stored).toContain('wibor_3m');
  });

  it('never keep the screens waiting: an office that does not answer is not a price on its way', async () => {
    const never = { read: () => new Promise<never>(() => undefined) };
    const slow = new PriceSync(
      { query: async () => [], tx: async () => undefined } as unknown as Db,
      new FakePrices(),
      new FakeFx(),
      new FakeInflation(),
      never,
      new FakeHousePrices(),
    );
    slow.onApplicationBootstrap();
    await vi.advanceTimersByTimeAsync(0);
    expect(slow.busy).toBe(false);
    slow.onApplicationShutdown();
  });
});

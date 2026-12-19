import { afterEach, describe, expect, it, vi } from 'vitest';
import { NbpRates, YahooPrices } from './sources.js';

afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown) =>
  vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status: 200 }));

describe('price and rate sources', () => {
  it('ask NBP only for a plain currency code', async () => {
    const fetch = answer({ rates: [{ effectiveDate: '2024-01-02', mid: 4 }] });
    vi.stubGlobal('fetch', fetch);
    expect(await new NbpRates().rates('X/../../a?b', '2024-01-01', '2024-01-05')).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(await new NbpRates().rates('usd', '2024-01-01', '2024-01-05')).toEqual([
      { date: '2024-01-02', rate: 4 },
    ]);
    expect(String(fetch.mock.calls[0][0])).toContain('/rates/a/usd/2024-01-01/2024-01-05/');
  });

  it('do not follow a redirect to another address', async () => {
    const fetch = answer({ quotes: [] });
    vi.stubGlobal('fetch', fetch);
    await new YahooPrices().search('CD Projekt');
    const [, init] = fetch.mock.calls[0];
    expect(init?.redirect).toBe('error');
  });
});

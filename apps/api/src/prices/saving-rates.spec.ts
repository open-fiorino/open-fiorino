import { afterEach, describe, expect, it, vi } from 'vitest';
import { bondIn, depositIn, PublicSavingRates } from './saving-rates.js';

const CSV = 'KEY,FREQ,TIME_PERIOD,OBS_VALUE,TITLE\nK,M,2026-09,2.95,"a, b"\nK,M,2026-10,2.98,"a, b"\n';
const PAGE = `<p>zamiana serii EDO1226 oraz EDO1236</p><h3>obligacje&nbsp;EDO1236</h3>
  <p>W pierwszym, rocznym&nbsp;okresie jest r&oacute;wne&nbsp;<b>5,35%</b> w skali roku</p>
  <h3>EDO0137</h3><p>W pierwszym, rocznym okresie jest równe 5,10% w skali roku</p>`;

describe('saving rates', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('takes the newest deposit rate of the ECB', () => {
    expect(depositIn(CSV)).toEqual({ kind: 'deposit', rate: 2.98, month: '2026-10' });
    expect(() => depositIn('')).toThrow();
    expect(() => depositIn('TIME_PERIOD,OBS_VALUE\n2026-10,NaN')).toThrow();
  });
  it('takes the bond sold this month', () => {
    expect(bondIn(PAGE, '2026-12-23')).toEqual({ kind: 'bond', rate: 5.35, month: '2026-12' });
    expect(bondIn(PAGE, '2027-01-02').rate).toBe(5.1);
    expect(() => bondIn(PAGE, '2027-02-02')).toThrow();
  });
  it('asks the two offices and says when one does not answer', async () => {
    const fetch = vi.fn(async (_url: string) => new Response(CSV));
    vi.stubGlobal('fetch', fetch);
    expect((await new PublicSavingRates().read('deposit')).rate).toBe(2.98);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 503 })),
    );
    await expect(new PublicSavingRates().read('bond')).rejects.toThrow('HTTP 503');
  });
});

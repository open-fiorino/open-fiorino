import { afterEach, describe, expect, it, vi } from 'vitest';
import { bondIn, ecbIn, nbpIn, PublicSharedRates, wiborIn } from './shared-rates.js';

const CSV = 'KEY,FREQ,TIME_PERIOD,OBS_VALUE,TITLE\nK,M,2026-09,2.95,"a, b"\nK,M,2026-10,2.98,"a, b"\n';
const PAGE = `<p>zamiana serii EDO1226 oraz EDO1236</p><h3>obligacje&nbsp;EDO1236</h3>
  <p>W pierwszym, rocznym&nbsp;okresie jest r&oacute;wne&nbsp;<b>5,35%</b> w skali roku</p>
  <h3>EDO0137</h3><p>W pierwszym, rocznym okresie jest równe 5,10% w skali roku</p>`;

describe('shared rates', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('takes the newest rate of the ECB', () => {
    expect(ecbIn('deposit', CSV)).toEqual({ kind: 'deposit', rate: 2.98, since: '2026-10-01' });
    expect(ecbIn('home_loan', CSV)).toEqual({ kind: 'home_loan', rate: 2.98, since: '2026-10-01' });
    for (const wrong of ['', '2026-10,NaN', '2026-10,50', '2026-10,-1', '2026-10,', '2026,5'])
      expect(() => ecbIn('home_loan', `TIME_PERIOD,OBS_VALUE\n${wrong}`), wrong).toThrow();
  });

  it('takes the bond sold this month', () => {
    expect(bondIn(PAGE, '2026-12-23')).toEqual({ kind: 'bond', rate: 5.35, since: '2026-12-01' });
    expect(bondIn(PAGE, '2027-01-02').rate).toBe(5.1);
    expect(() => bondIn(PAGE, '2027-02-02')).toThrow();
  });

  it('asks each office on its own and says when one does not answer', async () => {
    const fetch = vi.fn(async (_url: string) => new Response(CSV));
    vi.stubGlobal('fetch', fetch);
    const source = new PublicSharedRates();
    expect((await source.read('deposit'))[0]!.rate).toBe(2.98);
    expect((await source.read('homeLoan'))[0]!.kind).toBe('home_loan');
    expect(fetch.mock.calls.map(([url]) => /MIR\/([^?]+)/.exec(url)![1])).toEqual([
      'M.PL.B.L22.F.R.A.2250.PLN.N',
      'M.PL.B.A2C.A.R.A.2250.PLN.N',
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 503 })),
    );
    for (const s of ['bond', 'nbp', 'wibor'] as const)
      await expect(source.read(s)).rejects.toThrow('HTTP 503');
  });
});

/** The shape of the NBP archive, with its first and its last entry. */
const row = (since: string, rates: Record<string, string>) =>
  `<pozycje\n        obowiazuje_od="${since}">${Object.entries(rates)
    .map(([id, rate]) => `<pozycja\n id="${id}"\n oprocentowanie="${rate}" />`)
    .join('\n')}</pozycje>`;
const archive = (...rows: string[]) =>
  `﻿<?xml version="1.0" encoding="utf-8"?>\n<stopy_procentowe_archiwum data_publikacji="2015-03-04">${rows.join('\n')}\n</stopy_procentowe_archiwum>\n`;
const FIRST = row('1998-02-26', { ref: '24,00', lom: '27,00', red: '24,50' });
const LAST = row('2026-03-05', { ref: '3,75', lom: '4,25', dep: '3,25', red: '3,80', dys: '3,85' });

describe('the archive of the NBP rates', () => {
  it('gives every change with decimal commas, also entries without some rates', () => {
    const rates = nbpIn(archive(FIRST, LAST));
    expect(rates).toHaveLength(8);
    expect(rates[0]).toEqual({ kind: 'nbp_ref', since: '1998-02-26', rate: 24 });
    expect(rates.slice(3)).toEqual([
      { kind: 'nbp_ref', since: '2026-03-05', rate: 3.75 },
      { kind: 'nbp_lom', since: '2026-03-05', rate: 4.25 },
      { kind: 'nbp_dep', since: '2026-03-05', rate: 3.25 },
      { kind: 'nbp_red', since: '2026-03-05', rate: 3.8 },
      { kind: 'nbp_dys', since: '2026-03-05', rate: 3.85 },
    ]);
  });

  it('refuses a file that is broken, empty or says what no rate can be', () => {
    expect(() => nbpIn('')).toThrow('not the whole');
    expect(() => nbpIn(archive(FIRST, LAST).slice(0, -40))).toThrow('not the whole');
    expect(() => nbpIn(archive())).toThrow('none');
    expect(() => nbpIn('<html>Request rejected</html>')).toThrow();
    for (const wrong of ['50,00', '-1,00', '3.75', '', 'x'])
      expect(() => nbpIn(archive(FIRST, row('2026-03-05', { ref: wrong }))), wrong).toThrow('wrong rate');
    expect(() => nbpIn(archive(row('2026', { ref: '3,75' })))).toThrow('wrong day');
    expect(() => nbpIn(archive(row('2026-03-05', { lom: '3,75' })))).toThrow('no reference');
  });
});

describe('the monthly WIBOR of Eurostat', () => {
  const answer = (value: Record<string, number>) => ({
    id: ['freq', 'int_rt', 'geo', 'time'],
    size: [1, 3, 1, 2],
    value,
    dimension: {
      int_rt: { category: { index: { IRT_M1: 0, IRT_M3: 1, IRT_M6: 2 } } },
      time: { category: { index: { '2026-10': 0, '2026-11': 1 } } },
    },
  });

  it('gives each length its month and value', () => {
    expect(wiborIn(answer({ 0: 3.8, 1: 3.79, 2: 3.83, 3: 3.9, 4: 3.84, 5: 3.98 }))).toEqual([
      { kind: 'wibor_1m', since: '2026-11-01', rate: 3.79 },
      { kind: 'wibor_3m', since: '2026-11-01', rate: 3.9 },
      { kind: 'wibor_6m', since: '2026-11-01', rate: 3.98 },
    ]);
  });
  it('takes the month before when the last one has no value yet', () => {
    expect(wiborIn(answer({ 0: 3.8, 1: 3.79, 2: 3.83, 4: 3.84 }))).toEqual([
      { kind: 'wibor_1m', since: '2026-11-01', rate: 3.79 },
      { kind: 'wibor_3m', since: '2026-10-01', rate: 3.83 },
      { kind: 'wibor_6m', since: '2026-10-01', rate: 3.84 },
    ]);
  });
  it('refuses an answer without them', () => {
    for (const wrong of [
      null,
      {},
      answer({}),
      answer({ 1: 99, 3: 99, 5: 99 }),
      { ...answer({ 1: 4 }), id: [] },
    ])
      expect(() => wiborIn(wrong)).toThrow('no WIBOR');
  });
});

import { INTEGRATIONS } from '@bilans/integrations';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bankSources, parseIntegrated } from './integration.js';

const HEAD =
  'Data księgowania;Nadawca / Odbiorca;Rachunek źródłowy;Rachunek docelowy;Tytułem;Kwota operacji;Waluta;Typ operacji';
const read = (text: string) => parseIntegrated(new TextEncoder().encode(text));
const account = INTEGRATIONS.find((i) => i.id === 'pekao')!.kinds.find((k) => k.id === 'account')!;

describe('statements read by integrations', () => {
  afterEach(() => vi.restoreAllMocks());

  it('leaves other files alone, also ones that are no table', () => {
    expect(read('a;b\n1;2\n')).toBeNull();
    expect(parseIntegrated(new Uint8Array([0x50, 0x4b, 3, 4, 0]))).toBeNull();
  });
  it('takes what the file does not say as unknown', () => {
    const s = read(`${HEAD}\n01.12.2026;;;;;-20,00;;OPŁATA\nzły;;;;;1,00;PLN;X\n31.02.2026;;;;;1,00;PLN;X\n`);
    expect(s).toMatchObject({ bank: 'pekao', account: null, currency: 'PLN' });
    expect(s!.rows).toEqual([
      {
        date: '2026-12-01',
        amount: -20,
        description: 'OPŁATA',
        counterparty: '',
        counterAccount: '',
        balance: null,
      },
    ]);
    expect(s!.warnings).toHaveLength(1);
  });
  it('survives a parser that says little and stops one that is wrong', () => {
    const text = `${HEAD}\n01.12.2026;;;;;-20,00;PLN;OPŁATA\n`;
    const base = { type: 'expense', date: '2026-12-01', ref: 'a', source: '2', label: 'Opłata' } as const;
    const parsed = (amount: number) => ({
      account: { number: null, currency: null },
      assets: {},
      operations: [{ ...base, changes: [{ currency: 'PLN', amount }] }],
      balances: [],
      unrecognized: [],
    });
    const parse = vi.spyOn(account, 'parse').mockReturnValue(parsed(-20));
    expect(read(text)).toMatchObject({
      currency: 'PLN',
      rows: [{ description: 'Opłata', counterparty: '' }],
    });
    parse.mockReturnValue(parsed(NaN));
    expect(() => read(text)).toThrow('integration');
  });
  it('lists banks with their files for the import screen', () => {
    expect(bankSources().map((s) => [s.id, s.kinds.map((k) => k.id)])).toEqual([
      ['pekao', ['account', 'loan']],
    ]);
  });
});

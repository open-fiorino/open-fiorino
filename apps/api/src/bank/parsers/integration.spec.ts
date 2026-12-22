import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INTEGRATIONS } from '@openfiorino/integrations';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountKey, sameAccount } from './common.js';
import { parseIntegrated } from './integration.js';

const HEAD =
  'Data księgowania;Nadawca / Odbiorca;Rachunek źródłowy;Rachunek docelowy;Tytułem;Kwota operacji;Waluta;Typ operacji';
const readAll = (text: string) => parseIntegrated(new TextEncoder().encode(text));
const read = (text: string) => readAll(text)?.[0] ?? null;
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

  const example = (path: string) =>
    parseIntegrated(
      new Uint8Array(readFileSync(join(import.meta.dirname, '../../../../../integrations', path))),
    )!;
  it('gives every account of a file its own statement, and says once what was left out', () => {
    const [account, card, ...rest] = example('millennium/examples/account.csv');
    expect(rest).toEqual([]);
    expect(account).toMatchObject({
      account: '11116000000000000000000001',
      closingBalance: { amount: 3380 },
    });
    expect(card).toMatchObject({ account: '5100*0001', closingBalance: null, warnings: [] });
    expect(card!.rows.map((r) => r.amount)).toEqual([-39, -158.4]);
    expect(account!.warnings).toEqual(['Pominięto powtórzenia tej samej karty pod drugim numerem: 1.']);
  });
  it('knows the ends of a covered number, and the name where there is none', () => {
    expect(example('mbank/examples/operations.csv').map((s) => s.account)).toEqual([
      '1111*0001',
      '1111*0002',
    ]);
    expect(
      example('revolut/examples/account-english.csv').map((s) => [s.account, s.label, s.currency]),
    ).toEqual([
      [null, 'Current EUR', 'EUR'],
      [null, 'Savings EUR', 'EUR'],
    ]);
  });
  it('says what was left out also when nothing remains', () => {
    const only =
      'Rodzaj,Produkt,Data rozpoczęcia,Data zrealizowania,Opis,Kwota,Opłata,Waluta,State,Saldo\nX,Bieżące,2026-10-11 09:00:00,,Y,-11.00,0.00,PLN,PENDING,\n';
    expect(() => read(only)).toThrow(/nie ma żadnych operacji.*w toku: 1/);
  });
});

describe('numbers of accounts', () => {
  it('keeps a whole number, or the ends of a covered one', () => {
    expect(accountKey('PL11 1160 0000 0000 0000 0000 0001')).toBe('11116000000000000000000001');
    expect(accountKey('eKonto 1114 ... 0001')).toBe('1114*0001');
    expect(accountKey('510000******0001')).toBe('510000*0001');
    expect(accountKey('Konto 12')).toBeNull();
  });
  it('fits a covered number to whole ones with its ends', () => {
    expect(sameAccount('1114*0001', '11140000000000000000000001')).toBe(true);
    expect(sameAccount('11140000000000000000000001', '1114*0001')).toBe(true);
    expect(sameAccount('1114*0001', '11140000000000000000000002')).toBe(false);
    expect(sameAccount('1114*0001', '1115*0001')).toBe(false);
    expect(sameAccount('1', '2')).toBe(false);
  });
});

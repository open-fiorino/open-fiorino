import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { recognise, sources } from './sources.js';

const example = (path: string) => ({
  name: path,
  data: new Uint8Array(readFileSync(join(import.meta.dirname, '../../../../integrations', path))),
});
const text = (s: string) => ({ name: 'x.csv', data: new TextEncoder().encode(s) });

describe('sources', () => {
  it('puts banks and brokers in one list, each once, with steps for every file', () => {
    const list = sources();
    const names = list.map((s) => s.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'pl')));
    expect(names).toEqual(
      expect.arrayContaining(['Pekao', 'XTB', 'mBank', 'Alior', 'Revolut', 'Bossa (DM BOŚ)']),
    );
    expect(new Set(list.map((s) => s.id)).size).toBe(list.length);
    const kinds = list.flatMap((s) => s.kinds);
    expect(new Set(kinds.map((k) => k.id)).size).toBe(kinds.length);
    expect(kinds.every((k) => k.steps.length && k.brings && k.accept && k.looks)).toBe(true);
    // Only layouts we read from a real file ourselves say so.
    const checked = list.filter((s) => s.kinds.every((k) => k.checked?.by === 'us')).map((s) => s.id);
    expect(checked.sort()).toEqual(['bossa', 'pekao', 'xtb']);
    expect(list.find((s) => s.id === 'pekao')!.kinds.map((k) => k.target)).toEqual(['bank', 'loan']);
  });
});

describe('recognise', () => {
  it('tells a bank from a broker', () => {
    expect(recognise(example('pekao/examples/account.csv'))).toBe('bank');
    expect(recognise(example('pekao/examples/loan.csv'))).toBe('bank');
    expect(recognise(example('bossa/examples/financial.csv'))).toBe('broker');
    expect(recognise(example('xtb/examples/cash.xlsx'))).toBe('broker');
  });
  it('knows a statement of a bank also without operations, and says when it knows nothing', () => {
    const mbank =
      '#Data operacji;#Data księgowania;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji;\n';
    expect(recognise(text(mbank))).toBe('bank');
    expect(recognise(text('Dzień;Ile;Co\n1;2;3\n'))).toBeNull();
    expect(recognise(text(''))).toBeNull();
  });
});

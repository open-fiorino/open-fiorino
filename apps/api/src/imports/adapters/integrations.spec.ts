import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectKind, INTEGRATIONS, type Parsed } from '@openfiorino/integrations';
import { describe, expect, it } from 'vitest';
import { RawFile } from './adapter.js';
import { checkParsed, readFile, toBrokerFile } from './integration.js';

const ROOT = join(import.meta.dirname, '../../../../../integrations');

/**
 * Every example of an integration (`examples/<kind>*.csv` or `.xlsx`) against the JSON beside it. A new example
 * without one gets it on the first run: read it through before you commit it.
 */
describe.each(INTEGRATIONS.map((i) => [i.id, i] as const))('%s', (id, integration) => {
  const dir = join(ROOT, id, 'examples');
  const files = readdirSync(dir).filter((f) => !f.endsWith('.json'));

  it('describes each kind of its files with an example and texts', () => {
    expect(existsSync(join(ROOT, id, 'README.md'))).toBe(true);
    for (const k of integration.kinds) {
      expect(
        files.some((f) => f.startsWith(k.id)),
        `an example of ${k.id}`,
      ).toBe(true);
      const texts = integration.texts.pl.kinds[k.id];
      expect(texts.steps.length, `steps of ${k.id}`).toBeGreaterThan(0);
      expect(texts.brings).not.toBe('');
    }
  });

  it.each(files)('reads %s', (name) => {
    const file = readFile(new RawFile(name, readFileSync(join(dir, name))));
    const [best, next] = detectKind(file);
    expect(best.integration.id).toBe(id);
    expect(name.startsWith(best.kind.id), `${name} is taken for ${best.kind.id}`).toBe(true);
    if (next) expect(next.score).toBeLessThan(best.score - 0.1);

    const parsed = best.kind.parse(file);
    expect(checkParsed(parsed)).toEqual([]);
    expect(parsed.unrecognized).toEqual([]);
    // The same file again gives the same refs, so a second upload adds nothing.
    expect(best.kind.parse(file)).toEqual(parsed);
    const expected = join(dir, name.replace(/\.\w+$/, '.json'));
    if (!existsSync(expected)) writeFileSync(expected, `${JSON.stringify(parsed, null, 2)}\n`);
    expect(JSON.parse(JSON.stringify(parsed))).toEqual(JSON.parse(readFileSync(expected, 'utf8')));
  });

  it('only imports its own files and the kit, and reaches for nothing outside', () => {
    const sources = readdirSync(join(ROOT, id), { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'));
    for (const f of sources) {
      const code = readFileSync(join(ROOT, id, f), 'utf8');
      const from = [...code.matchAll(/(?:from|import)\s*\(?\s*['"`]([^'"`]*)/g)].map((m) => m[1]);
      for (const path of from)
        expect(path, `${id}/${f}`).toMatch(/^(\.\.\/kit\/index\.js|\.\/[\w-]+\.(js|json))$/);
      expect(code, `${id}/${f}`).not.toMatch(
        /\b(fetch|XMLHttpRequest|WebSocket|process|globalThis|global|require|eval|Function|Deno|Bun)\b|\bimport\s*\(|\bimport\.meta\b|\.constructor\b/,
      );
    }
  });
});

describe('checkParsed', () => {
  const good = (): Parsed => ({
    account: { number: null, currency: 'PLN' },
    assets: { ABC: { name: 'ABC' } },
    operations: [
      {
        type: 'buy',
        date: '2026-03-02',
        changes: [
          { asset: 'ABC', amount: 2 },
          { currency: 'PLN', amount: -205 },
        ],
        price: 100,
        fee: 5,
        ref: '1',
        source: '2',
        label: 'K',
      },
    ],
    balances: [],
    unrecognized: [],
  });
  const broken = (change: (p: Parsed) => void) => {
    const p = good();
    change(p);
    return checkParsed(p).length;
  };
  it('lets a good result through and turns the fee into its own operation', () => {
    expect(checkParsed(good())).toEqual([]);
    expect(toBrokerFile(good()).ops.map((o) => [o.type, o.externalId, o.amount])).toEqual([
      ['buy', '1', -200],
      ['fee', '1|fee', -5],
    ]);
  });
  it('stops what would spoil the books', () => {
    expect(broken((p) => (p.operations[0].date = '2026-02-30'))).toBe(1);
    expect(broken((p) => (p.operations[0].date = 'yesterday'))).toBe(1);
    expect(broken((p) => (p.operations[0].ref = ''))).toBe(1);
    expect(broken((p) => p.operations.push(p.operations[0]))).toBe(1);
    expect(broken((p) => (p.operations[0].price = NaN))).toBe(1);
    expect(broken((p) => (p.operations[0].fee = -1))).toBe(1);
    expect(broken((p) => (p.operations[0].type = 'sell'))).toBe(1);
    expect(broken((p) => (p.assets = {}))).toBe(1);
    expect(broken((p) => (p.operations[0].changes = []))).toBe(2);
    expect(() => toBrokerFile({ ...good(), assets: {} })).toThrow('integration');
  });
  it('gives the tax withheld from a dividend apart, before tax and after it', () => {
    const p = good();
    p.operations = [
      {
        type: 'dividend',
        date: '2026-06-10T10:00:00',
        about: 'ABC',
        changes: [{ currency: 'PLN', amount: 81 }],
        tax: 19,
        ref: 'd',
        source: '3',
        label: 'Dividend',
      },
    ];
    expect(toBrokerFile(p).ops.map((o) => [o.type, o.symbol, o.amount])).toEqual([
      ['dividend', 'ABC.PL', 100],
      ['tax', 'ABC.PL', -19],
    ]);
  });
  it('says when the balance of the file differs from the sum of the changes', () => {
    const p = good();
    p.balances = [{ date: '2026-03-31', currency: 'PLN', amount: -205 }];
    expect(toBrokerFile(p).warnings).toEqual([]);
    p.balances = [{ date: '2026-03-31', currency: 'PLN', amount: 0 }];
    expect(toBrokerFile(p).warnings[0]).toContain('-205');
    p.balances = [{ date: null, asset: 'ABC', amount: 1 }];
    expect(toBrokerFile(p).warnings[0]).toContain('ABC');
  });
});

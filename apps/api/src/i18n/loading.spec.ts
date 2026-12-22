import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const read: string[] = [];

vi.mock(import('./texts.js'), async (real) => {
  const texts = await real();
  const note =
    <A extends unknown[], R>(f: (...a: A) => R) =>
    (...a: A) => {
      const caller = new Error().stack?.split('\n').find((l) => l.includes('/src/') && !l.includes('/i18n/'));
      read.push(`${caller?.replace(/.*\/src\/|\)$/g, '') ?? '?'} ${String(a[0])}`);
      return f(...a);
    };
  return {
    ...texts,
    tr: note(texts.tr),
    plural: note((n: number, key) => texts.plural(n, key)),
    problem: note(texts.problem),
  };
});

const SRC = fileURLToPath(new URL('..', import.meta.url));
/** Entry points of a process of their own: they start work as soon as they load. */
const STARTS = /^(main|cli\/main|reading\/(file|pdf)-worker|testing\/child-worker)\.ts$/;

describe('texts', () => {
  it('are never read while a module loads, so each one follows the language of its request', async () => {
    const modules = readdirSync(SRC, { recursive: true })
      .map(String)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts') && !STARTS.test(f));
    for (const file of modules) await import(/* @vite-ignore */ `${SRC}${file}`);
    expect(read).toEqual([]);
  }, 60_000);
});

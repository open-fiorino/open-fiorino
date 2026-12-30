import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const ROOT = new URL('../../../', import.meta.url);
const text = (path: string) => readFileSync(new URL(path, ROOT), 'utf8');
/** For tests only: invented prices and a pretended provider of bank data. */
const TESTS = ['FAKE_PRICES', 'FAKE_BANKS'];

test('every setting the app reads is described for whoever runs it', () => {
  const src = new URL('apps/api/src/', ROOT);
  const read = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts') && !f.startsWith('testing/'))
    .flatMap((f) => [
      ...readFileSync(new URL(f, src), 'utf8').matchAll(/\benv\??\.?\[?'?([A-Z][A-Z_]{2,})\b/g),
    ])
    .map((m) => m[1]!);
  const names = [...new Set(read)].filter((n) => !TESTS.includes(n));
  expect(names.length).toBeGreaterThan(15);
  const env = text('.env.example');
  const doc = text('docs/image.md');
  const missing = names.filter((n) => !new RegExp(`^${n}=`, 'm').test(env) && !doc.includes(`\`${n}\``));
  expect(missing, 'describe them in .env.example or docs/image.md').toEqual([]);
  // And compose.yml passes on what .env.example offers, or the line there would do nothing. Compose reads
  // COMPOSE_PROFILES itself.
  const compose = text('compose.yml');
  const offered = [...env.matchAll(/^([A-Z_]+)=/gm)]
    .map((m) => m[1]!)
    .filter((n) => n !== 'COMPOSE_PROFILES');
  expect(offered.filter((n) => !compose.includes(`\${${n}`))).toEqual([]);
});

import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';

const base = process.env['E2E_DATABASE_URL'] ?? 'postgres://bilans:bilans@127.0.0.1:5442/bilans_e2e';
const run = (url: string, ...args: string[]) =>
  execFileSync('node', args, {
    encoding: 'utf8',
    stdio: 'pipe',
    env: {
      ...process.env,
      LOAD_DATABASE_URL: url,
      LOAD_PORT: String(Number(process.env['E2E_PORT'] ?? 4410) + 190),
    },
  });

test('invented homes for load tests are copied whole and every screen opens on them', () => {
  test.setTimeout(180_000);
  const url = base.replace(/_e2e$/, '_e2e_load');
  // It throws when a new table has no place in the copy, or when a copied row leads nowhere.
  const seeded = run(url, '--import', 'tsx', 'scripts/load/seed.mjs', '20');
  expect(seeded).toContain('households 23');
  expect(run(url, 'scripts/load/visit.mjs', '--people', '2', '--seconds', '4')).toContain(', 0 errors');
});

test('load tests refuse a database that is not theirs', () => {
  expect(() => run(base, '--import', 'tsx', 'scripts/load/seed.mjs', '1')).toThrow(/must end with _load/);
});

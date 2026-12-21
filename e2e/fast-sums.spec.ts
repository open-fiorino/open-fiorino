import { readFileSync } from 'node:fs';
import { expect, request, test } from '@playwright/test';
import { ownServer } from './own-server';

/**
 * The functions behind sums of transactions answer for everything at once. Here they are compared with the earlier
 * ones, which asked about each transaction, on invented data with duplicates, hidden purchases, splits and transfers.
 */

const MIGRATIONS = 'apps/api/migrations';

const REWRITTEN = [
  ['202612221630_hidden_accounts.sql', 'bank_account_seen'],
  ['202612221630_hidden_accounts.sql', 'tx_transfer_seen'],
  ['202612222050_hidden_account_numbers.sql', 'hidden_numbers'],
  ['202612222050_hidden_account_numbers.sql', 'seen_tx'],
  ['202612221630_hidden_accounts.sql', 'seen_tx_parts'],
  ['202612221710_possible_duplicates.sql', 'counted_tx'],
  ['202612221710_possible_duplicates.sql', 'counted_tx_parts'],
] as const;

/** A function of an earlier migration under another name, calling the earlier ones too. */
function earlier(file: string, name: string): string {
  const text = readFileSync(`${MIGRATIONS}/${file}`, 'utf8');
  const start = text.lastIndexOf(`FUNCTION ${name}(`);
  const end = text.indexOf('\n$$;', start) + 4;
  return REWRITTEN.reduce(
    (sql, [, called]) => sql.replaceAll(new RegExp(`\\b${called}\\(`, 'g'), `old_${called}(`),
    `CREATE ${text.slice(start, end)}`,
  );
}

test('sums found at once are the same as asked about one by one', async () => {
  test.setTimeout(60_000);
  const server = await ownServer('sums');
  try {
    const { sql } = server;
    for (const [file, name] of REWRITTEN) await sql(earlier(file, name));
    await sql(`
      INSERT INTO households (id) OVERRIDING SYSTEM VALUE VALUES (1), (2);
      INSERT INTO users (id, household_id, email, name, password_hash, role) OVERRIDING SYSTEM VALUE VALUES
        (1, 1, 'ola@example.com', 'Ola', 'x', 'owner'), (2, 1, 'jan@example.com', 'Jan', 'x', 'viewer'),
        (3, 1, 'kuba@example.com', 'Kuba', 'x', 'child'), (4, 2, 'ewa@example.com', 'Ewa', 'x', 'owner');
      INSERT INTO bank_accounts (id, household_id, user_id, name, currency, number) OVERRIDING SYSTEM VALUE VALUES
        (1, 1, 1, 'A', 'PLN', '11114020040000300200000001'), (2, 1, 1, 'B', 'EUR', '11114020040000300200000002'),
        (3, 1, NULL, 'C', 'PLN', '11114020040000300200000003'), (4, 2, 4, 'D', 'PLN', '');
      INSERT INTO account_access (user_id, bank_account_id, level) VALUES (2, 2, 'hidden'), (3, 1, 'full');
      INSERT INTO categories (id, household_id, name) OVERRIDING SYSTEM VALUE VALUES (901, 1, 'X'), (902, 2, 'Y');
      INSERT INTO imports (id, household_id, user_id, bank_account_id, kind, filename) OVERRIDING SYSTEM VALUE
        SELECT a * 10 + n, CASE WHEN a = 4 THEN 2 ELSE 1 END, CASE WHEN a = 4 THEN 4 ELSE 1 END, a, 'bank', 'x'
        FROM generate_series(1, 4) a, generate_series(1, 3) n;
      INSERT INTO fx_rates (currency, date, rate) VALUES ('EUR', '2025-01-01', 4.25), ('EUR', '2026-03-01', 4.5);`);
    // The same few days and amounts, so there are many groups with rows of the same and of other statements.
    await sql(`SELECT setseed(0.42)`);
    await sql(`
      INSERT INTO bank_tx (account_id, import_id, source, fingerprint, occurrence, date, amount, description,
                           counterparty, transfer, transfer_by, transfer_account_id, not_duplicate, category_id)
      SELECT a, CASE WHEN r < 0.2 THEN NULL ELSE a * 10 + 1 + (r * 3)::int % 3 END,
             CASE WHEN r < 0.2 THEN 'manual' ELSE 'file' END, 'f' || g, 1,
             date '2026-01-01' + (g % 40), -1 - (g % 7), 'Zakup 11 1140 2004 0000 3002 0000 0002', 'Sklep',
             g % 11 = 0, CASE WHEN g % 11 = 0 THEN 'auto' END, CASE WHEN g % 22 = 0 AND a <> 4 THEN 2 END,
             g % 13 = 0, CASE WHEN g % 3 = 0 THEN CASE WHEN a = 4 THEN 902 ELSE 901 END END
      FROM (SELECT g, 1 + g % 4 AS a, random() AS r FROM generate_series(1, 1600) g) x`);
    await sql(`
      INSERT INTO tx_hidden (tx_id, user_id, hidden_by, until)
      SELECT id, 2, 1, CASE id % 3 WHEN 0 THEN NULL WHEN 1 THEN current_date + 5 ELSE current_date - 5 END
      FROM bank_tx WHERE account_id IN (1, 3) AND id % 5 = 0`);
    await sql(`
      INSERT INTO bank_tx_splits (tx_id, category_id, amount)
      SELECT id, 901, amount / 2 FROM bank_tx, generate_series(1, 2) WHERE account_id = 1 AND id % 17 = 0`);

    for (const viewer of [1, 2, 3, 4]) {
      const [{ n }] = await sql<{ n: number }>(`SELECT count(*)::int AS n FROM possible_duplicates($1)`, [
        viewer,
      ]);
      expect(n, `viewer ${viewer}`).toBeGreaterThan(50);
      const home = viewer === 4 ? '(4)' : '(1, 2, 3)';
      const sides: [string, string, string][] = [
        [
          'duplicates',
          `SELECT id FROM possible_duplicates($1) AS id`,
          `SELECT id FROM bank_tx WHERE account_id IN ${home} AND maybe_duplicate(id, $1)`,
        ],
        ...['seen_tx', 'seen_tx_parts', 'counted_tx', 'counted_tx_parts'].map(
          (name): [string, string, string] => {
            const row = (f: string) =>
              `SELECT (to_jsonb(x) - 'created_at')::text AS id FROM ${f}($1) x WHERE x.account_id IN ${home}`;
            return [name, row(name), row(`old_${name}`)];
          },
        ),
      ];
      const [numbers] = await sql('SELECT hidden_numbers($1) AS now, old_hidden_numbers($1) AS before', [
        viewer,
      ]);
      expect(numbers!['now'], `hidden numbers of viewer ${viewer}`).toBe(numbers!['before']);
      // Not one row of another home, so the time of a screen does not grow with the server.
      for (const name of ['seen_tx', 'seen_tx_parts', 'counted_tx', 'counted_tx_parts']) {
        const [outside] = await sql<{ n: number }>(
          `SELECT count(*)::int AS n FROM ${name}($1) x WHERE x.account_id NOT IN ${home}`,
          [viewer],
        );
        expect(outside!.n, `${name} of viewer ${viewer} outside the home`).toBe(0);
      }
      for (const [name, now, before] of sides) {
        const differ = await sql(`(${now} EXCEPT ALL ${before}) UNION ALL (${before} EXCEPT ALL ${now})`, [
          viewer,
        ]);
        expect(differ, `${name} of viewer ${viewer}`).toEqual([]);
      }
    }
  } finally {
    await server.stop();
  }
});

test('one instrument as a home sees it is the same as on the list of all of them', async () => {
  const server = await ownServer('instrument');
  try {
    const { sql } = server;
    await sql(`
      INSERT INTO households (id) OVERRIDING SYSTEM VALUE VALUES (1), (2);
      INSERT INTO instruments (id, symbol, name, currency, source_symbol, isin) OVERRIDING SYSTEM VALUE VALUES
        (101, 'AAA.PL', 'AAA.PL', 'PLN', NULL, NULL), (102, 'BBB.PL', 'Bbb', 'EUR', 'BBB.DE', NULL),
        (103, '=CCC.US|US0000000001', '=CCC.US|US0000000001', 'USD', 'CCC', 'US0000000001'),
        (104, 'CCC.US', 'CCC.US', NULL, NULL, NULL);
      INSERT INTO instrument_notes (household_id, instrument_id, name, source_id) VALUES
        (1, 101, 'Own name', NULL), (1, 102, NULL, 103), (1, 104, NULL, 103), (2, 101, NULL, 102);`);
    for (const home of [1, 2, 3]) {
      const all = await sql('SELECT i.* FROM instruments_of($1) i WHERE i.id > 100 ORDER BY i.id', [home]);
      const each = await sql(
        'SELECT i.* FROM instruments x CROSS JOIN LATERAL instrument_of($1, x.id) i WHERE x.id > 100 ORDER BY i.id',
        [home],
      );
      expect(all).toHaveLength(4);
      expect(each, `home ${home}`).toEqual(all);
    }
  } finally {
    await server.stop();
  }
});

test('every foreign key has an index, so removing something does not read whole tables', async () => {
  const server = await ownServer('keys');
  try {
    const missing = await server.sql(`
      SELECT f.conrelid::regclass::text AS "table", a.attname AS "column" FROM pg_constraint f
      JOIN pg_attribute a ON a.attrelid = f.conrelid AND a.attnum = f.conkey[1]
      WHERE f.contype = 'f' AND NOT EXISTS (
        SELECT 1 FROM pg_index i WHERE i.indrelid = f.conrelid AND i.indkey[0] = f.conkey[1])`);
    expect(missing).toEqual([]);
  } finally {
    await server.stop();
  }
});

test('rates come for the own currency of a share whose borrowed prices have none', async () => {
  const server = await ownServer('rates');
  try {
    const { sql } = server;
    await sql(`
      INSERT INTO households (id) OVERRIDING SYSTEM VALUE VALUES (901);
      INSERT INTO users (id, household_id, email, name, password_hash, role) OVERRIDING SYSTEM VALUE VALUES
        (901, 901, 'ola@example.com', 'Ola', 'x', 'owner');
      INSERT INTO instruments (id, symbol, name, currency) OVERRIDING SYSTEM VALUE VALUES
        (101, 'AAA.UK', 'AAA.UK', 'SEK'), (102, 'BRAK.UK', 'BRAK.UK', NULL);
      INSERT INTO instrument_notes (household_id, instrument_id, source_id) VALUES (901, 101, 102);
      INSERT INTO broker_accounts (id, household_id, user_id, broker, number, name) OVERRIDING SYSTEM VALUE VALUES
        (901, 901, 901, 'xtb', '1000001', 'A');
      INSERT INTO broker_ops (account_id, instrument_id, source, external_id, type, time, quantity, price, amount)
        VALUES (901, 101, 'manual', '1', 'buy', '2026-01-02T10:00:00', 1, 10, -10);`);
    const page = await request.newContext({ baseURL: server.baseURL });
    const data = { email: 'ewa@example.com', password: 'correct-horse', name: 'Ewa' };
    expect((await page.post('/api/auth/register', { data })).ok()).toBe(true);
    // Any new trade starts fetching prices and rates for the whole server.
    const trade = await page.post('/api/investments/operations', {
      data: {
        newAccount: { name: 'B', broker: 'other', wrapper: 'regular' },
        items: [{ type: 'buy', date: '2026-02-02', symbol: 'AAA.PL', quantity: 1, price: 10 }],
      },
    });
    expect(trade.ok(), await trade.text()).toBe(true);
    await expect
      .poll(async () => (await sql(`SELECT 1 FROM fx_rates WHERE currency = 'SEK' LIMIT 1`)).length)
      .toBe(1);
    await page.dispose();
  } finally {
    await server.stop();
  }
});

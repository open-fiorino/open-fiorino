import { spawnSync } from 'node:child_process';
import { createHash, randomBytes, scryptSync } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type pg from 'pg';
import { mcp } from './helpers';
import { ownServer } from './own-server';

/** A home from before the chat left the app: saved conversations, a layout with the chat and an agent key. */

const NO_CHAT = '202612280830_no_chat.sql';
const MIGRATIONS = 'apps/api/migrations';
const TOKEN = `openfiorino_${randomBytes(32).toString('base64url')}`;
const CHAT_TABLES = ['chat_consents', 'chat_threads', 'chat_messages', 'chat_usage'];

const earlier = async (db: pg.Client) => {
  await db.query('CREATE TABLE migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
  for (const file of readdirSync(MIGRATIONS)
    .sort()
    .filter((f) => f.endsWith('.sql') && f < NO_CHAT)) {
    await db.query(readFileSync(`${MIGRATIONS}/${file}`, 'utf8'));
    await db.query('INSERT INTO migrations (name) VALUES ($1)', [file]);
  }
  const salt = randomBytes(16);
  const one = async (query: string, params: unknown[] = []) => (await db.query(query, params)).rows[0].id;
  const home = await one(`INSERT INTO households (name, bank_ready) VALUES ('Dom', true) RETURNING id`);
  const ola = await one(
    `INSERT INTO users (household_id, role, email, name, password_hash) VALUES ($1, 'owner', 'ola@example.com', 'Ola', $2) RETURNING id`,
    [home, `${salt.toString('hex')}:${scryptSync('correct-horse', salt, 64).toString('hex')}`],
  );
  await db.query(`INSERT INTO user_layout (user_id, features) VALUES ($1, $2)`, [
    ola,
    { chat: { on: true, seen: 1 }, saving: { on: true, seen: 0 } },
  ]);
  await db.query('INSERT INTO chat_consents (user_id) VALUES ($1)', [ola]);
  const thread = await one(`INSERT INTO chat_threads (user_id, title) VALUES ($1, 'Kino') RETURNING id`, [
    ola,
  ]);
  await db.query(
    `INSERT INTO chat_messages (thread_id, role, text) VALUES ($1, 'user', 'Ile na kino?'), ($1, 'assistant', '42 zł')`,
    [thread],
  );
  await db.query(`INSERT INTO chat_usage (user_id, day, questions) VALUES ($1, '2026-12-20', 1)`, [ola]);
  await db.query(
    `INSERT INTO api_tokens (user_id, name, token_hash, scope) VALUES ($1, 'Laptop', $2, 'read')`,
    [ola, createHash('sha256').update(TOKEN).digest('hex')],
  );
};

test('saved conversations go with the migration, a copy from before still restores, and old keys read', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  let copy = Buffer.alloc(0);
  const server = await ownServer('chat_gone', {}, async (db) => {
    await earlier(db);
    const { database, user, password, host, port } = db;
    copy = spawnSync('pg_dump', ['--format=custom', '--no-owner'], {
      env: {
        ...process.env,
        PGHOST: host,
        PGPORT: String(port),
        PGUSER: user,
        PGPASSWORD: String(password),
        PGDATABASE: database,
      },
      maxBuffer: 1e9,
    }).stdout;
  });
  const after = async () => {
    const left = await server.sql<{ t: string | null }>(
      `SELECT to_regclass(t)::text AS t FROM unnest($1::text[]) AS t`,
      [CHAT_TABLES],
    );
    expect(left.map((r) => r.t)).toEqual([null, null, null, null]);
    const agent = await mcp(server.baseURL, TOKEN);
    expect((await agent.call('list_accounts')).error).toBe(false);
    await agent.client.close();

    const page = await browser.newPage({ baseURL: server.baseURL });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/sign-in');
    await page.getByLabel('E-mail').fill('ola@example.com');
    await page.getByLabel('Hasło').fill('correct-horse');
    await page.getByRole('button', { name: 'Zaloguj się' }).click();
    await expect(page).not.toHaveURL(/\/sign-in/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.goto('/settings/account');
    await expect(page.locator('main li').filter({ hasText: 'Agent AI (MCP)' })).toContainText(
      '1 aktywny klucz',
    );
    expect(errors).toEqual([]);
    await page.close();
  };
  try {
    expect(copy.subarray(0, 5).toString()).toBe('PGDMP');
    await after();

    await server.halt();
    const done = await server.command(['restore', '--yes'], copy);
    expect(done.code, done.err).toBe(0);
    expect(await server.sql('SELECT title FROM chat_threads')).toEqual([{ title: 'Kino' }]);
    await server.resume();
    await after();
  } finally {
    await server.stop();
  }
});

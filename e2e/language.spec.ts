import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, type Playwright, test } from '@playwright/test';
import pg from 'pg';
import { apiToken, mcp } from './helpers';

const EN = { 'X-Language': 'en' };
const PL = { 'X-Language': 'pl' };

/** A new person with a home, signed in on a context that sends `headers` with every request. */
async function person(playwright: Playwright, baseURL: string, headers: Record<string, string> = {}) {
  const r = await playwright.request.newContext({ baseURL, extraHTTPHeaders: headers });
  const email = `${randomUUID()}@example.com`;
  const signUp = await r.post('/api/auth/register', {
    data: { email, password: 'correct-horse', name: 'Ola' },
  });
  expect(signUp.ok()).toBe(true);
  return r;
}

const statement = (lines: string[]) => ({
  name: 'lista.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    [
      'mBank S.A. Bankowość Detaliczna;',
      '#Data operacji;#Opis operacji;#Rachunek;#Kategoria;#Kwota;',
      ...lines,
    ].join('\n') + '\n',
  ),
});
const POLISH = statement([
  '2026-12-03;"LIDL 12";"eKonto 1111 ... 0001";"Zakupy";-40,00 PLN;;',
  '2026-12-04;"Dystrybutor 7";"eKonto 1111 ... 0001";"Paliwo";-50,25 PLN;;',
  '2026-12-05;"Pensja";"eKonto 1111 ... 0001";"Wynagrodzenie";4321,10 PLN;;',
]);

/** One text of each kind a person reads from the server, asked with `headers`. */
async function texts(r: APIRequestContext, headers: Record<string, string>) {
  const form = await (await r.patch('/api/auth/me', { headers, data: { name: ' ' } })).json();
  const access = await (await r.get('/api/loans/999999', { headers })).json();
  const reminders = await (await r.get('/api/reminders?day=2026-12-20', { headers })).json();
  const report = await (await r.get('/api/reports/2026/csv?tab=wealth', { headers })).text();
  const chat = await (
    await r.post('/api/chat/ask', { headers, data: { question: 'Ile mamy na kontach?' } })
  ).json();
  return {
    form: form.message,
    access: [access.code, access.message],
    reminder: reminders.due.find((d: { kind: string }) => d.kind === 'payment').text,
    report: report.replace(/^﻿/, '').split(';')[0],
    source: chat.messages[1].sources[0].label,
  };
}

const POLISH_TEXTS = {
  form: 'Podaj imię',
  access: ['loans.noLoan', 'Nie ma takiego kredytu.'],
  reminder: 'Płatność Prąd: 120,50 zł, 23 grudnia',
  report: 'Raport 2026',
  source: 'Konta bankowe',
};

test('the server answers in English when the app asks, and in Polish without a language', async ({
  playwright,
  baseURL,
}) => {
  const r = await person(playwright, baseURL!);
  const bill = { name: 'Prąd', amount: 120.5, cycle: 'monthly', anchor: '2026-12-23', accountId: null };
  expect((await r.post('/api/bills', { data: bill })).status()).toBe(201);
  expect((await r.post('/api/chat/consent')).ok()).toBe(true);

  expect(await texts(r, EN)).toEqual({
    form: 'Enter your first name',
    access: ['loans.noLoan', 'There is no such loan.'],
    reminder: 'Payment Prąd: 120.50 PLN, 23 December',
    report: 'Report 2026',
    source: 'Bank accounts',
  });
  expect(await texts(r, {})).toEqual(POLISH_TEXTS);
  expect(await texts(r, PL)).toEqual(POLISH_TEXTS);
  // The browser's own language alone changes nothing while the app speaks Polish.
  expect(await texts(r, { 'Accept-Language': 'en-GB,en;q=0.9' })).toEqual(POLISH_TEXTS);
});

test('requests in two languages at once never mix, also after waiting for the database', async ({
  playwright,
  baseURL,
}) => {
  const r = await person(playwright, baseURL!);
  const asks = Array.from({ length: 40 }, (_, i) => (i % 2 ? EN : PL));
  const answers = await Promise.all(
    asks.map(async (headers, i) => {
      const a =
        i % 4 < 2
          ? await r.get(`/api/loans/${999990 + i}`, { headers })
          : await r.patch('/api/auth/me', { headers, data: { name: '' } });
      return (await a.json()) as { code: string; message: string };
    }),
  );
  answers.forEach((a, i) => {
    const english = asks[i] === EN;
    if (i % 4 < 2) {
      expect(a.code).toBe('loans.noLoan');
      expect(a.message).toBe(english ? 'There is no such loan.' : 'Nie ma takiego kredytu.');
    } else expect(a.message).toBe(english ? 'Enter your first name' : 'Podaj imię');
  });
});

test('a saved choice wins over the app; everyone starts on automatic', async ({ playwright, baseURL }) => {
  const r = await person(playwright, baseURL!);
  expect((await (await r.get('/api/auth/me')).json()).language).toBe('auto');
  const wrong = await r.patch('/api/auth/me', { headers: EN, data: { language: 'de' } });
  expect(wrong.status()).toBe(400);
  expect((await wrong.json()).message).toBe('Choose a language: automatic, Polish or English.');

  expect((await r.patch('/api/auth/me', { data: { language: 'en' } })).ok()).toBe(true);
  expect((await (await r.get('/api/loans/1', { headers: PL })).json()).message).toBe(
    'There is no such loan.',
  );
  expect((await r.patch('/api/auth/me', { data: { language: 'pl' } })).ok()).toBe(true);
  expect((await (await r.get('/api/loans/1', { headers: EN })).json()).message).toBe(
    'Nie ma takiego kredytu.',
  );
});

test('an agent reads in the saved choice, else in the language the app was last used in', async ({
  playwright,
  baseURL,
}) => {
  const r = await person(playwright, baseURL!);
  const { call } = await mcp(baseURL!, await apiToken(r));
  const missing = async () => (await call('get_loan', { loanId: 999999 })).data.error;

  expect(await missing()).toBe('Nie ma takiego kredytu.');
  await r.get('/api/auth/me', { headers: EN });
  expect(await missing()).toBe('There is no such loan.');
  expect((await r.patch('/api/auth/me', { headers: EN, data: { language: 'pl' } })).ok()).toBe(true);
  expect(await missing()).toBe('Nie ma takiego kredytu.');
});

test('a home made in English starts with English categories and still sorts Polish statements', async ({
  playwright,
  baseURL,
}) => {
  const r = await person(playwright, baseURL!, EN);
  expect((await (await r.post('/api/bank/import', { multipart: { file: POLISH } })).json()).rowsNew).toBe(3);
  const { items } = await (await r.get('/api/bank/transactions')).json();
  expect(
    Object.fromEntries(
      items.map((t: { description: string; category: string }) => [t.description, t.category]),
    ),
  ).toEqual({
    'LIDL 12': 'Food',
    'Dystrybutor 7': 'Transport',
    Pensja: 'Salary',
  });
  const names = (await (await r.get('/api/bank/categories')).json()).map((c: { name: string }) => c.name);
  expect(names).toEqual(expect.arrayContaining(['Food', 'Eating out', 'Fixed bills', 'Salary']));
  expect(names).not.toContain('Jedzenie');
});

test('an export has the same columns and numbers in both languages; only headings change', async ({
  playwright,
  baseURL,
}) => {
  const r = await person(playwright, baseURL!);
  expect((await (await r.post('/api/bank/import', { multipart: { file: POLISH } })).json()).rowsNew).toBe(3);
  const rows = async (headers: Record<string, string>) =>
    (await (await r.get('/api/reports/2026/csv?tab=flow&day=2026-12-20', { headers })).text())
      .replace(/^﻿/, '')
      .trimEnd()
      .split('\r\n')
      .map((line) => line.split(';'));
  const pl = await rows(PL);
  const en = await rows(EN);
  expect(en.map((row) => row.length)).toEqual(pl.map((row) => row.length));
  const numbers = (table: string[][]) =>
    table.map((row) => row.map((c) => (/^-?[\d ]+(,\d+)?%?$/.test(c) ? c : '')));
  expect(numbers(en)).toEqual(numbers(pl));
  expect(numbers(pl).flat().filter(Boolean)).toContain('4321,10');
  expect(en[0]).not.toEqual(pl[0]);
});

test('people from before the choice have automatic', async () => {
  const base = new URL(
    process.env['E2E_DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino_e2e',
  );
  const name = `${base.pathname.slice(1).replace(/_e2e$/, '')}_lang_e2e`;
  const on = async <T>(db: string, work: (c: pg.Client) => Promise<T>) => {
    const c = new pg.Client({ connectionString: new URL(`/${db}`, base).href });
    await c.connect();
    try {
      return await work(c);
    } finally {
      await c.end();
    }
  };
  await on('postgres', (c) =>
    c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`).then(() => c.query(`CREATE DATABASE ${name}`)),
  );
  const migrate = async () => {
    const before = process.env['DATABASE_URL'];
    process.env['DATABASE_URL'] = new URL(`/${name}`, base).href;
    try {
      const { migrate } = await import('../apps/api/dist/db/migrate.js');
      return (await migrate()) as string[];
    } finally {
      process.env['DATABASE_URL'] = before;
    }
  };
  try {
    await migrate();
    await on(name, async (c) => {
      await c.query('ALTER TABLE users DROP COLUMN language, DROP COLUMN last_language');
      await c.query(`DELETE FROM migrations WHERE name LIKE '%user_language%'`);
      const { rows } = await c.query<{ id: number }>('INSERT INTO households DEFAULT VALUES RETURNING id');
      await c.query(
        `INSERT INTO users (email, name, password_hash, household_id, role) VALUES ('ola@example.com', 'Ola', 'x', $1, 'owner')`,
        [rows[0]!.id],
      );
    });
    expect(await migrate()).toEqual([expect.stringContaining('user_language')]);
    expect(
      await on(name, async (c) => (await c.query('SELECT language, last_language FROM users')).rows),
    ).toEqual([{ language: 'auto', last_language: null }]);
  } finally {
    await on('postgres', (c) => c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));
  }
});

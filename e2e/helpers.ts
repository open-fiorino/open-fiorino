import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { type APIRequestContext, expect, type Page } from '@playwright/test';
import pg from 'pg';
import { serial, writeXlsx } from '../apps/api/src/testing/xlsx';

type Cell = string | number | null;

/** The server the tests talk to and its database; tests of one day have their own (`e2e/on-day.ts`). */
export const testServer: { url?: string; database: string } = {
  database:
    process.env['E2E_DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino_e2e',
};

/** Straight to the test database, for what the app has no screen for yet. */
export async function sql<T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> {
  const db = new pg.Client({ connectionString: testServer.database });
  await db.connect();
  try {
    return (await db.query(query, params)).rows as T[];
  } finally {
    await db.end();
  }
}

/** A month `years` after this one, as `YYYY-MM`: a due date or a goal that never passes, whatever the day. */
export const inYears = (years: number, month = '06') => `${new Date().getUTCFullYear() + years}-${month}`;

/**
 * A fresh account for every test; the browser is signed in too. A new home has no budget; most tests want the
 * envelopes a home had before, so they are on unless `budget` is `none`.
 */
export async function signUp(
  page: Page,
  budget: 'envelopes' | 'none' = 'envelopes',
): Promise<{ email: string }> {
  const email = `${randomUUID()}@example.com`;
  const r = await page.request.post('/api/auth/register', {
    data: { email, password: 'correct-horse', name: 'Test' },
  });
  expect(r.ok()).toBe(true);
  if (budget === 'envelopes') await withEnvelopes(page.request);
  return { email };
}

/** Envelopes for the home of a person signed up straight through the server, as homes had before. */
export async function withEnvelopes(request: APIRequestContext) {
  const saved = await request.put('/api/savings', { data: { budget: 'envelopes' } });
  expect(saved.ok(), await saved.text()).toBe(true);
}

/** The first account of the test server, made by `admin.setup.ts`. */
export const ADMIN = { email: 'admin@example.com', password: 'correct-horse', name: 'Ola' };

export function xtbFile(
  rows: [type: string, symbol: string | null, time: string, amount: number, comment: string][],
  account = '1000001',
) {
  let id = 500;
  const cells: Cell[][] = rows.map(([type, symbol, time, amount, comment]) => [
    type,
    symbol,
    symbol,
    symbol && 'STOCK',
    serial(time),
    amount,
    String(++id),
    comment,
    'My Trades',
    null,
  ]);
  return {
    name: 'historia.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(
      writeXlsx({
        'Cash Operations': [
          ['Account number', account],
          ['Cash Operations'],
          [
            'Type',
            'Instrument',
            'Ticker',
            'Category',
            'Time',
            'Amount',
            'ID',
            'Comment',
            'Product',
            'Position ID',
          ],
          ...cells,
        ],
        'Open Positions': [
          ['Product', 'Metric', 'Amount', 'Currency'],
          ['My Trades', 'Value', 0, 'PLN'],
        ],
      }),
    ),
  };
}

export const upload = (request: APIRequestContext, file: ReturnType<typeof xtbFile>) =>
  request.post('/api/imports/broker', { multipart: { file, wrapper: 'regular' } });

export async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

/** An invented mBank statement: [date, title, counterparty, amount, balance?] per row, newest first like the bank. */
export function mbankFile(
  rows: [
    date: string,
    title: string,
    counterparty: string,
    amount: number,
    balance?: number,
    counterAccount?: string,
  ][],
  account = '11 1140 2004 0000 3002 0000 0001',
  name = 'mbank.csv',
) {
  const money = (x: number) => x.toFixed(2).replace('.', ',');
  const lines = [
    'mBank S.A. Bankowość Detaliczna;',
    '#Numer rachunku;',
    `${account};`,
    '#Waluta;',
    'PLN;',
    '#Data operacji;#Data księgowania;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji;',
    ...rows.map(
      ([d, title, who, amount, balance, number = '']) =>
        `${d};${d};OPERACJA;${title};${who};${number};${money(amount)};${balance === undefined ? '' : money(balance)};`,
    ),
  ];
  return { name, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n') + '\n') };
}

export const uploadBank = (
  request: APIRequestContext,
  file: ReturnType<typeof mbankFile>,
  fields: Record<string, string> = {},
) => request.post('/api/bank/import', { multipart: { ...fields, file } });

export type Role = 'owner' | 'importer' | 'viewer' | 'child';
export type Level = 'full' | 'balance' | 'hidden';
export type Kind = 'bank' | 'broker' | 'loan' | 'thing' | 'deposit';

/** Until invitations exist: moves a signed-up person into another household with a role. */
export async function joinHousehold(page: Page, householdId: number, role: Role): Promise<number> {
  const me = await (await page.request.get('/api/auth/me')).json();
  await sql('UPDATE users SET household_id = $1, role = $2 WHERE id = $3', [householdId, role, me.id]);
  return me.id;
}

const ACCESS_COLUMN: Record<Kind, string> = {
  bank: 'bank_account_id',
  broker: 'broker_account_id',
  loan: 'loan_id',
  thing: 'thing_id',
  deposit: 'deposit_id',
};
const ACCESS_TABLE: Record<Kind, string> = {
  bank: 'bank_accounts',
  broker: 'broker_accounts',
  loan: 'loans',
  thing: 'things',
  deposit: 'deposits',
};

/** What one person sees of an account, until the household screen sets it. */
export async function setLevel(userId: number, kind: Kind, id: number, level: Level) {
  await sql(`DELETE FROM account_access WHERE user_id = $1 AND ${ACCESS_COLUMN[kind]} = $2`, [userId, id]);
  await sql(`INSERT INTO account_access (user_id, ${ACCESS_COLUMN[kind]}, level) VALUES ($1, $2, $3)`, [
    userId,
    id,
    level,
  ]);
}

/** Makes an account shared by the whole household. */
export async function share(kind: Kind, id: number) {
  await sql(`UPDATE ${ACCESS_TABLE[kind]} SET user_id = NULL WHERE id = $1`, [id]);
}

// Errors of the MCP SDK itself, e.g. an unknown tool, come as plain text.
const parse = (text: string) => {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

/** A real MCP client with an API token, on `/mcp` or the older `/api/mcp`; `call` gives the parsed answer of a tool. */
export async function mcp(baseURL: string, token: string, path: '/mcp' | '/api/mcp' = '/mcp') {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(path, baseURL), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as { text: string }[])[0].text;
    return { error: r.isError === true, data: parse(text) };
  };
  return { client, call };
}

/** As if the last proof that it is the person was longer ago than it lasts, so a sensitive action asks again. */
export async function proofRunsOut(request: APIRequestContext) {
  const { id } = await (await request.get('/api/auth/me')).json();
  await sql(`UPDATE sessions SET confirmed_at = now() - interval '6 minutes' WHERE user_id = $1`, [id]);
}

/** Gives the proof in the window that asks for it. */
export async function confirmIt(page: Page, password = 'correct-horse') {
  const window = page.getByRole('dialog', { name: 'Potwierdź, że to Ty' });
  await window.getByLabel('Hasło').fill(password);
  await window.getByRole('button', { name: 'Potwierdź', exact: true }).click();
  return window;
}

/** An API token of the signed-in person, made through the API. */
export async function apiToken(request: APIRequestContext, scope: 'read' | 'write' = 'write') {
  const r = await request.post('/api/auth/tokens', {
    data: { name: 'Agent', scope },
  });
  expect(r.ok()).toBe(true);
  return (await r.json()).token as string;
}

/** Opens one of the views of a loan. */
export const loanView = (page: Page, name: 'Przegląd' | 'Harmonogram' | 'Kalkulatory' | 'Umowa i zmiany') =>
  viewLink(page, name).click();

/** One of the views of a screen: nested under its entry in the menu of a computer, else in its header. */
export const viewLink = (page: Page, name: string) =>
  page
    .locator('nav[aria-label^="Widoki: "]:visible, ul[aria-label^="Widoki: "]:visible')
    .getByRole('link', { name, exact: true });

/** An action from the row under the band of a screen. */
export async function headerAction(page: Page, name: string) {
  // Some actions wait for the data of the screen.
  await page.waitForLoadState('networkidle');
  const action = page.locator('app-header .acts').locator('[appMain], [appMore]').filter({ hasText: name });
  await expect(action).toBeVisible();
  return action;
}

/** Drops a brokerage file on the Import screen and saves it as an account of the given kind. */
export async function importBrokerFile(
  page: Page,
  file: Parameters<ReturnType<Page['locator']>['setInputFiles']>[0],
  kind = 'Zwykły rachunek',
) {
  await page.locator('app-source-import input[type=file]').last().setInputFiles(file);
  const review = page.getByTestId('broker-review');
  await review.getByRole('button', { name: new RegExp(`^${kind}`) }).click();
  await review.getByRole('button', { name: /^Zapisz/ }).click();
}

/** Takes every ready envelope with its proposed amount, as "Zaczynamy" does. */
export async function startEnvelopes(request: APIRequestContext, month: string) {
  const { items } = await (await request.get(`/api/envelopes/start?month=${month}`)).json();
  const r = await request.post('/api/envelopes/start', {
    data: {
      month,
      items: items.map((i: { key: string; amount: number }) => ({ key: i.key, amount: i.amount })),
    },
  });
  expect(r.ok(), await r.text()).toBe(true);
}

/**
 * Bodies of the answers whose address fits, as the page asks for them. They are read before the page gets them:
 * read afterwards, a body may already be dropped by the browser.
 */
export async function keepAnswers(page: Page, address: string | RegExp): Promise<string[]> {
  const kept: string[] = [];
  await page.route(address, async (route) => {
    const response = await route.fetch();
    kept.push(await response.text());
    await route.fulfill({ response });
  });
  return kept;
}

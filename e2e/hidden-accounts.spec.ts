import { randomUUID } from 'node:crypto';
import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import {
  apiToken,
  joinHousehold,
  mbankFile,
  mcp,
  setLevel,
  share,
  sql,
  upload,
  uploadBank,
  xtbFile,
} from './helpers';

/**
 * Ola keeps a savings account hidden from Jan. Nothing Jan can reach tells him it exists: an own
 * transfer to it is an ordinary expense for him, a statement with its number answers like an unknown
 * number, and Ola's empty upload stays hers.
 */

test.describe.configure({ mode: 'serial' });

const DAILY = '11 1140 2004 0000 3002 0000 3901';
const SAVINGS = '11 1140 2004 0000 3002 0000 3902';
const UNKNOWN = '11 1140 2004 0000 3002 0000 3903';
const BROKER_HIDDEN = '3900001';

interface Person {
  page: Page;
  id: number;
  householdId: number;
}

let ola: Person;
let jan: Person;
let daily: number;
let savings: number;
let brokerHidden: number;
let emptyUpload: number;

async function person(browser: Browser, name: string): Promise<Person> {
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name },
  });
  expect(r.ok()).toBe(true);
  const me = await r.json();
  return { page, id: me.id, householdId: me.householdId };
}

async function json(request: APIRequestContext, url: string) {
  const r = await request.get(url);
  expect(r.status(), url).toBe(200);
  return r.json();
}

const totals = async (request: APIRequestContext, account: number) => {
  const t = await json(request, `/api/bank/transactions/totals?account=${account}`);
  return { expenses: Number(t.expenses), transfers: Number(t.transfers) };
};

const savingsFile = () =>
  mbankFile(
    [
      ['2026-12-12', 'Wypłata na wakacje', '', -300],
      ['2026-12-10', 'Przelew z konta osobistego', '', 500],
    ],
    SAVINGS,
    'oszczednosci.csv',
  );

test.beforeAll(async ({ browser }) => {
  ola = await person(browser, 'Ola');
  jan = await person(browser, 'Jan');
  await joinHousehold(jan.page, ola.householdId, 'owner');
  const o = ola.page.request;
  daily = (
    await (
      await uploadBank(
        o,
        mbankFile(
          [
            ['2026-12-10', 'Przelew na oszczędności', '', -500],
            ['2026-12-09', 'Kawa', '', -20],
          ],
          DAILY,
          'osobiste.csv',
        ),
      )
    ).json()
  ).accountId;
  const imp = await (await uploadBank(o, savingsFile())).json();
  savings = imp.accountId;
  expect(imp.transfers).toBe(2);
  await setLevel(jan.id, 'bank', savings, 'hidden');

  brokerHidden = (
    await (
      await upload(
        o,
        xtbFile(
          [['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']],
          BROKER_HIDDEN,
        ),
      )
    ).json()
  ).accountId;
  await setLevel(jan.id, 'broker', brokerHidden, 'hidden');

  const [row] = await sql<{ id: string }>(
    `INSERT INTO imports (household_id, user_id, kind, filename) VALUES ($1, $2, 'bank', 'puste-oli.csv') RETURNING id`,
    [ola.householdId, ola.id],
  );
  emptyUpload = Number(row.id);
});

test.afterAll(async () => {
  await ola.page.close();
  await jan.page.close();
});

test('an own transfer to a hidden account is an ordinary expense for the person who does not see it', async () => {
  expect(await totals(ola.page.request, daily)).toEqual({ expenses: 20, transfers: 1 });
  expect(await totals(jan.page.request, daily)).toEqual({ expenses: 520, transfers: 0 });

  const rows = (await json(jan.page.request, `/api/bank/transactions?account=${daily}`)).items;
  expect(
    rows.map((r: { transfer: boolean; transferBy: string | null }) => [r.transfer, r.transferBy]),
  ).toEqual([
    [false, null],
    [false, null],
  ]);
  expect((await json(jan.page.request, '/api/bank/transactions?kind=transfer')).total).toBe(0);

  const data = (await json(jan.page.request, '/api/account/export')).tables;
  const exported = data.bank_tx.filter((t: { account_id: number }) => t.account_id === daily);
  expect(exported).toHaveLength(2);
  for (const t of exported) {
    expect(t.transfer).toBe(false);
    expect(t.transfer_account_id).toBeNull();
  }
  expect(JSON.stringify(data)).not.toContain(String(SAVINGS.replace(/ /g, '')));
});

test('a loan repaid from a hidden account keeps that account id out of the export', async () => {
  const r = await ola.page.request.post('/api/loans', {
    data: {
      name: 'Dom',
      amount: 1000,
      firstDue: '2026-01-15',
      months: 12,
      rate: 5,
      kind: 'equal',
      accountId: savings,
    },
  });
  expect(r.ok()).toBe(true);
  const loan = (await r.json()).id;
  await share('loan', loan);

  const exportOf = async (p: Person) => (await json(p.page.request, '/api/account/export')).tables;
  const mine = await exportOf(ola);
  expect(mine.loans.find((l: { id: number }) => l.id === loan).account_id).toBe(savings);

  const his = await exportOf(jan);
  expect(his.loans.find((l: { id: number }) => l.id === loan).account_id).toBeNull();
  const refs = await sql<{ table: string; column: string }>(
    `SELECT c.conrelid::regclass::text AS "table", a.attname AS "column" FROM pg_constraint c
     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.confrelid = 'bank_accounts'::regclass`,
  );
  const bankIds = (tables: Record<string, Record<string, unknown>[]>) => [
    ...(tables.bank_accounts ?? []).map((a) => Number(a.id)),
    ...refs.flatMap(({ table, column }) => (tables[table] ?? []).map((row) => Number(row[column]))),
  ];
  expect(refs.length).toBeGreaterThan(3);
  expect(bankIds(his)).not.toContain(savings);
  expect(bankIds(his)).toContain(daily);
  expect(bankIds(mine)).toContain(savings);
  await ola.page.request.delete(`/api/loans/${loan}`);
});

test('the same through MCP: sums, and a new row paired with the hidden account', async ({ baseURL }) => {
  const { client, call } = await mcp(baseURL!, await apiToken(jan.page.request));
  const found = await call('search_bank_transactions', { account: daily });
  expect(found.error).toBe(false);
  expect(Number(found.data.totals.expenses)).toBe(520);
  expect(Number(found.data.totals.transfers)).toBe(0);

  const added = await call('add_cash_transaction', {
    date: '2026-12-12',
    amount: 300,
    description: 'Zwrot od Oli',
    dryRun: false,
  });
  expect(added.error).toBe(false);
  expect(added.data.transfer).toBe(false);
  const cash = added.data.accountId;
  expect(Number((await call('search_bank_transactions', { account: cash })).data.totals.income)).toBe(300);
  const olaSees = (await json(ola.page.request, `/api/bank/transactions?account=${savings}`)).items;
  expect(olaSees.find((t: { amount: number }) => Number(t.amount) === -300).transfer).toBe(true);

  const hidden = await call('add_cash_transaction', {
    date: '2026-12-12',
    amount: -1,
    description: 'x',
    accountId: savings,
    dryRun: false,
  });
  const missing = await call('add_cash_transaction', {
    date: '2026-12-12',
    amount: -1,
    description: 'x',
    accountId: 999_999_999,
    dryRun: false,
  });
  expect(hidden).toEqual(missing);

  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).filter((n) => /import|upload|export/.test(n))).toEqual([]);
  await client.close();
});

test('a statement with the number of a hidden account answers like an unknown number', async () => {
  const j = jan.page.request;
  const preview = async (account: string) => {
    const r = await j.post('/api/bank/preview', {
      multipart: { file: mbankFile([['2026-12-10', 'Przelew z konta osobistego', '', 500]], account) },
    });
    expect(r.status()).toBe(201);
    // The number and the name made of it come from the file.
    const { account: _number, name: _name, ...rest } = await r.json();
    return rest;
  };
  expect(await preview(SAVINGS)).toEqual(await preview(UNKNOWN));
  expect((await preview(SAVINGS)).accountId).toBeNull();
  expect((await preview(SAVINGS)).duplicates).toBe(0);

  const imp = await uploadBank(
    j,
    mbankFile([['2026-12-10', 'Przelew z konta osobistego', '', 500]], SAVINGS),
  );
  expect(imp.status()).toBe(201);
  const created = (await imp.json()).accountId;
  expect(created).not.toBe(savings);
  const [{ count }] = await sql<{ count: string }>('SELECT count(*) FROM bank_tx WHERE account_id = $1', [
    savings,
  ]);
  expect(Number(count)).toBe(2);

  expect((await (await uploadBank(ola.page.request, savingsFile())).json()).accountId).toBe(savings);

  const later = await uploadBank(
    ola.page.request,
    mbankFile([['2026-12-15', 'Na oszczędności', '', -200, undefined, SAVINGS]], DAILY, 'osobiste-2.csv'),
  );
  expect((await later.json()).transfers).toBe(1);
  const [paired] = await sql<{ other: string }>(
    `SELECT transfer_account_id AS other FROM bank_tx WHERE account_id = $1 AND amount = -200`,
    [daily],
  );
  expect(Number(paired.other)).toBe(savings);
  expect(await totals(jan.page.request, daily)).toEqual({ expenses: 720, transfers: 0 });
  expect((await totals(ola.page.request, daily)).transfers).toBe(2);

  // One Jan sees is refused in words, unless they run the home.
  await sql("UPDATE users SET role = 'importer' WHERE id = $1", [jan.id]);
  const visible = await uploadBank(j, mbankFile([['2026-12-01', 'Coś', '', -1]], DAILY));
  await sql("UPDATE users SET role = 'owner' WHERE id = $1", [jan.id]);
  expect(visible.status()).toBe(403);
});

test('a brokerage file with the number of a hidden account answers like an unknown number', async () => {
  const file = () =>
    xtbFile([['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']], BROKER_HIDDEN);
  const r = await upload(jan.page.request, file());
  expect(r.status()).toBe(201);
  const mine = await r.json();
  expect(mine.accountId).not.toBe(brokerHidden);
  expect(mine.rowsNew).toBeGreaterThan(0);
  expect((await (await upload(ola.page.request, file())).json()).accountId).toBe(brokerHidden);
});

test('an upload that brought no account is seen, taken back and exported only by its author', async () => {
  const files = async (p: Person) =>
    (await json(p.page.request, '/api/imports?pageSize=100')).items.map((i: { id: number }) => i.id);
  const exported = async (p: Person) =>
    (await json(p.page.request, '/api/account/export')).tables.imports.map((i: { id: number }) => i.id);

  expect(await files(jan)).not.toContain(emptyUpload);
  expect(await exported(jan)).not.toContain(emptyUpload);
  const theirs = await jan.page.request.delete(`/api/imports/${emptyUpload}`);
  const none = await jan.page.request.delete('/api/imports/999999999');
  expect([theirs.status(), await theirs.json()]).toEqual([none.status(), await none.json()]);

  expect(await files(ola)).toContain(emptyUpload);
  expect(await exported(ola)).toContain(emptyUpload);
  expect((await ola.page.request.delete(`/api/imports/${emptyUpload}`)).status()).toBe(204);
  expect(await files(ola)).not.toContain(emptyUpload);
});

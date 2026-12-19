import { randomUUID } from 'node:crypto';
import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import { apiToken, joinHousehold, mbankFile, mcp, setLevel, sql, uploadBank } from './helpers';

/**
 * Ola keeps a savings account hidden from Jan. Transfers to it name its number as the account on the other
 * side and in their text; Jan reads them everywhere without the number, Ola with it.
 */

test.describe.configure({ mode: 'serial' });

const SHARED = '11 1140 2004 0000 3002 0000 6801';
const SAVINGS = '11 1140 2004 0000 3002 0000 6802';
const JANS = '11 1140 2004 0000 3002 0000 6803';
const DIGITS = SAVINGS.replace(/ /g, '');

interface Person {
  page: Page;
  id: number;
  householdId: number;
}

let ola: Person;
let jan: Person;
let shared: number;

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

/** Whether an answer names the savings number, however it is written. */
const names = (data: unknown) => JSON.stringify(data).replace(/[\s-]/g, '').includes(DIGITS);

const descriptions = async (p: Person) =>
  (await json(p.page.request, `/api/bank/transactions?account=${shared}`)).items
    .map((t: { description: string }) => t.description)
    .sort();

test.beforeAll(async ({ browser }) => {
  ola = await person(browser, 'Ola');
  jan = await person(browser, 'Jan');
  await joinHousehold(jan.page, ola.householdId, 'manager');
  const o = ola.page.request;
  const savings = (
    await (
      await uploadBank(o, mbankFile([['2026-12-10', 'Wpłata', '', 500]], SAVINGS, 'oszczednosci.csv'))
    ).json()
  ).accountId;
  await setLevel(jan.id, 'bank', savings, 'hidden');
  shared = (
    await (
      await uploadBank(
        o,
        mbankFile(
          [
            ['2026-12-10', `Na oszczędności PL${SAVINGS}`, 'Ola', -500, undefined, SAVINGS],
            ['2026-12-08', `Zwrot z konta ${DIGITS}`, '', 100],
            ['2026-12-07', 'Kawa', '', -20],
          ],
          SHARED,
          'wspolne.csv',
        ),
      )
    ).json()
  ).accountId;
  await sql('UPDATE bank_accounts SET user_id = NULL WHERE id = $1', [shared]);
  await uploadBank(o, mbankFile([['2026-12-10', 'Przelew własny', '', -500]], SHARED, 'wspolne-2.csv'));
});

test.afterAll(async () => {
  await ola.page.close();
  await jan.page.close();
});

test('the list, its search and the duplicate hint show the number only to the person who sees the account', async () => {
  expect(await descriptions(ola)).toEqual([
    'Kawa',
    `Na oszczędności PL${SAVINGS}`,
    'Przelew własny',
    `Zwrot z konta ${DIGITS}`,
  ]);
  expect(await descriptions(jan)).toEqual(['Kawa', 'Na oszczędności', 'Przelew własny', 'Zwrot z konta']);

  const list = (p: Person, q = '') =>
    json(p.page.request, `/api/bank/transactions?account=${shared}&pageSize=100${q}`);
  expect(names(await list(ola))).toBe(true);
  expect(names(await list(jan))).toBe(false);
  const copy = (await list(jan)).items.find(
    (t: { description: string }) => t.description === 'Przelew własny',
  );
  expect(copy.duplicate.description).toBe('Na oszczędności');

  for (const q of [DIGITS, '3002 0000 6802', DIGITS.slice(-8)]) {
    expect((await list(ola, `&q=${encodeURIComponent(q)}`)).total, q).toBeGreaterThan(0);
    expect((await list(jan, `&q=${encodeURIComponent(q)}`)).total, q).toBe(0);
    expect((await json(ola.page.request, `/api/search?q=${encodeURIComponent(q)}`)).transactions).not.toEqual(
      [],
    );
    expect((await json(jan.page.request, `/api/search?q=${encodeURIComponent(q)}`)).transactions).toEqual([]);
  }
});

test('category proposals, hidden purchases and the data download leave the number out', async () => {
  const proposals = await json(jan.page.request, '/api/bank/transactions/proposals');
  expect(proposals.items.map((t: { description: string }) => t.description)).toContain('Na oszczędności');
  expect(names(proposals)).toBe(false);

  const own = (
    await (
      await uploadBank(
        jan.page.request,
        mbankFile([['2026-12-11', `Prezent, konto ${SAVINGS}`, '', -40]], JANS, 'jan.csv'),
      )
    ).json()
  ).accountId;
  const [gift] = await sql<{ id: string }>('SELECT id FROM bank_tx WHERE account_id = $1', [own]);
  const hide = await jan.page.request.put(`/api/bank/transactions/${gift.id}/privacy`, {
    data: { hiddenFrom: [ola.id], until: null },
  });
  expect(hide.status()).toBe(204);
  const hidden = await json(jan.page.request, '/api/bank/hidden');
  expect(hidden.map((t: { description: string }) => t.description)).toEqual(['Prezent, konto']);

  const exportOf = async (p: Person) =>
    (await json(p.page.request, '/api/account/export')).tables.bank_tx.filter(
      (t: { account_id: number }) => t.account_id === shared,
    );
  const janRows = await exportOf(jan);
  expect(janRows).toHaveLength(4);
  expect(names(janRows)).toBe(false);
  expect(janRows.map((t: { counter_account: string }) => t.counter_account)).toEqual(['', '', '', '']);
  const olaRows = await exportOf(ola);
  expect(olaRows.map((t: { counter_account: string }) => t.counter_account)).toContain(DIGITS);
});

test('the agent and the chat do not get the number either', async ({ baseURL }) => {
  const ask = async (p: Person) => {
    const { client, call } = await mcp(baseURL!, await apiToken(p.page.request));
    const found = await call('search_bank_transactions', { account: shared });
    const searched = await call('search_bank_transactions', { q: DIGITS });
    await client.close();
    expect(found.error).toBe(false);
    return { found: found.data, searched: searched.data.total };
  };
  const forOla = await ask(ola);
  expect([names(forOla.found), forOla.searched]).toEqual([true, 1]);
  const forJan = await ask(jan);
  expect([names(forJan.found), forJan.searched]).toEqual([false, 0]);

  const chat = async (p: Person) => {
    await p.page.request.post('/api/chat/consent');
    const r = await p.page.request.post('/api/chat/ask', { data: { question: 'Pokaż ostatnie transakcje' } });
    expect(r.ok()).toBe(true);
    return r.json();
  };
  expect(names(await chat(ola))).toBe(true);
  const answer = await chat(jan);
  expect(answer.messages[1].text).toContain('Na oszczędności');
  expect(names(answer)).toBe(false);
});

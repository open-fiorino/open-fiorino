import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { contrasts } from './contrast.helpers';
import { apiToken, joinHousehold, mbankFile, mcp, setLevel, signUp, sql, uploadBank } from './helpers';

/**
 * Money moved between own accounts names the account in place of a category, is one row in the list of all
 * accounts and the same choice on both sides; categories wear the colour and icon of their envelopes.
 */

const DAILY = '11 1140 2004 0000 3002 0000 4101';
const SAVINGS = '11 1140 2004 0000 3002 0000 4102';

interface Row {
  id: number;
  amount: number;
  description: string;
  transfer: boolean;
  transferBy: string | null;
  transferAccountId: number | null;
  transferAccount: string | null;
  category: string | null;
}

async function json(r: APIRequestContext, url: string) {
  const res = await r.get(url);
  expect(res.status(), url).toBe(200);
  return res.json();
}

const list = async (r: APIRequestContext, query = '') =>
  (await json(r, `/api/bank/transactions?pageSize=200${query}`)) as { items: Row[]; total: number };
const totals = (r: APIRequestContext, query = '') =>
  json(r, `/api/bank/transactions/totals${query ? `?${query}` : ''}`);
const row = async (r: APIRequestContext, description: string, query = '') =>
  (await list(r, query)).items.find((t) => t.description === description)!;

/** Everyday and savings accounts; 400 zł for gifts leaves one and comes to the other a day later. */
async function twoAccounts(r: APIRequestContext) {
  const upload = async (file: ReturnType<typeof mbankFile>, name: string) => {
    const id = (await (await uploadBank(r, file)).json()).accountId as number;
    await r.patch(`/api/bank/accounts/${id}`, { data: { name } });
    return id;
  };
  const daily = await upload(
    mbankFile(
      [
        ['2026-12-10', 'Na prezenty', '', -400],
        ['2026-12-09', 'ZAKUP KARTA 1234', 'Lidl Przykładowo', -50],
        ['2026-12-01', 'Pensja', 'Firma Przykład', 3000],
      ],
      DAILY,
      'codzienne.csv',
    ),
    'Codzienne',
  );
  const savings = await upload(
    mbankFile(
      [
        ['2026-12-11', 'Od siebie', '', 400],
        ['2026-12-02', 'Odsetki', 'Bank Przykład', 3],
      ],
      SAVINGS,
      'oszczednosci.csv',
    ),
    'Oszczędności',
  );
  return { daily, savings };
}

const categoryId = async (r: APIRequestContext, name: string) =>
  ((await json(r, '/api/bank/categories')) as { id: number; name: string }[]).find((c) => c.name === name)!
    .id;

test('a transfer picked by hand shows the account, leaves spending and shows on the other account @phone', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  const { daily, savings } = await twoAccounts(r);
  const gift = await row(r, 'Na prezenty', `&account=${daily}`);
  expect(gift).toMatchObject({ transfer: true, transferAccount: 'Oszczędności' });

  // A category on one side ends the transfer on both.
  const gifts = await categoryId(r, 'Zakupy');
  expect((await r.patch(`/api/bank/transactions/${gift.id}`, { data: { categoryId: gifts } })).ok()).toBe(
    true,
  );
  expect(await row(r, 'Od siebie', `&account=${savings}`)).toMatchObject({
    transfer: false,
    transferBy: 'user',
  });
  expect(await totals(r)).toMatchObject({ expenses: 450, income: 3403, transfers: 0 });

  await page.goto(`/transactions?account=${daily}`);
  await page.getByRole('button', { name: 'Szczegóły: Na prezenty' }).click();
  const panel = page.getByRole('dialog');
  const where = panel.getByLabel('Kategoria lub konto docelowe');
  await expect(where).toHaveValue(`c:${gifts}`);
  await where.selectOption({ label: 'Oszczędności' });
  await expect(panel.getByText('To przelew między Twoimi kontami.')).toBeVisible();
  await expect(panel.getByText('Zawsze tak dla podobnych')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Zapisane.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Na prezenty/ })).toContainText('Na konto: Oszczędności');
  await expect(page.getByRole('row', { name: /Na prezenty/ })).toContainText('−400,00 zł');
  expect(await totals(r)).toMatchObject({ expenses: 50, income: 3003, transfers: 1 });

  await page.goto(`/transactions?account=${savings}`);
  await expect(page.getByRole('row', { name: /Od siebie/ })).toContainText('Z konta: Codzienne');
  expect(await row(r, 'Od siebie', `&account=${savings}`)).toMatchObject({
    transfer: true,
    transferBy: 'user',
    transferAccountId: daily,
  });
  await page.getByRole('button', { name: 'Szczegóły: Od siebie' }).click();
  await expect(page.getByRole('dialog').getByLabel('Kategoria lub konto, z którego przyszły')).toHaveValue(
    `a:${daily}`,
  );
});

test('a choice by hand waits for the other side and is not undone later', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  const daily = (
    await (await uploadBank(r, mbankFile([['2026-12-10', 'Na wakacje', '', -700]], DAILY, 'a.csv'))).json()
  ).accountId;
  const savings = (
    await (await uploadBank(r, mbankFile([['2026-12-01', 'Odsetki', '', 3]], SAVINGS, 'b.csv'))).json()
  ).accountId;
  const trip = await row(r, 'Na wakacje');
  const mark = await r.patch(`/api/bank/transactions/${trip.id}`, {
    data: { transfer: { accountId: savings } },
  });
  expect(mark.ok()).toBe(true);
  expect(await totals(r)).toMatchObject({ expenses: 0, transfers: 1 });

  await uploadBank(r, mbankFile([['2026-12-12', 'Wpływ', '', 700]], SAVINGS, 'c.csv'));
  expect(await row(r, 'Wpływ', `&account=${savings}`)).toMatchObject({
    transfer: true,
    transferBy: 'user',
    transferAccountId: daily,
  });
  expect((await list(r)).total).toBe(2);

  // Removing an unrelated row checks every automatic mark again; hand-made ones stay.
  const interest = await row(r, 'Odsetki');
  expect((await r.delete(`/api/bank/transactions/${interest.id}`)).ok()).toBe(true);
  expect(await row(r, 'Na wakacje', `&account=${daily}`)).toMatchObject({
    transfer: true,
    transferBy: 'user',
  });

  // An account outside the app: a transfer without a pair; its old pair counts again.
  const outside = await r.patch(`/api/bank/transactions/${trip.id}`, {
    data: { transfer: { accountId: null } },
  });
  expect(outside.ok()).toBe(true);
  expect(await row(r, 'Na wakacje', `&account=${daily}`)).toMatchObject({
    transfer: true,
    transferAccountId: null,
  });
  expect(await row(r, 'Wpływ', `&account=${savings}`)).toMatchObject({ transfer: false });
  expect(await totals(r)).toMatchObject({ expenses: 0, income: 700 });

  const itself = await r.patch(`/api/bank/transactions/${trip.id}`, {
    data: { transfer: { accountId: daily } },
  });
  expect(itself.status()).toBe(400);
});

test('the list of all accounts has one row for a transfer and counts, pages and sums agree', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  const { daily, savings } = await twoAccounts(r);

  const all = await list(r);
  expect(all.items.map((t) => t.description).sort()).toEqual([
    'Na prezenty',
    'Odsetki',
    'Pensja',
    'ZAKUP KARTA 1234',
  ]);
  expect(all.total).toBe(4);
  expect(await totals(r)).toMatchObject({ count: 4, transfers: 1, expenses: 50, income: 3003 });
  expect((await list(r, `&account=${daily}`)).total).toBe(3);
  expect((await list(r, `&account=${savings}`)).items.map((t) => t.description)).toEqual([
    'Od siebie',
    'Odsetki',
  ]);
  expect(await totals(r, `account=${savings}`)).toMatchObject({ count: 2, transfers: 1 });

  const pages = [];
  for (let p = 1; p <= 4; p++)
    pages.push(...(await json(r, `/api/bank/transactions?pageSize=1&page=${p}`)).items);
  expect(pages.map((t: Row) => t.id).sort()).toEqual(all.items.map((t) => t.id).sort());
  expect((await json(r, '/api/bank/transactions?pageSize=1&page=5')).items).toEqual([]);

  // A search or a filter that finds only the incoming side shows that side.
  expect((await list(r, '&q=siebie')).items.map((t) => t.description)).toEqual(['Od siebie']);
  expect(await totals(r, 'q=siebie')).toMatchObject({ count: 1, transfers: 1 });
  expect((await list(r, '&kind=transfer')).items.map((t) => t.description)).toEqual(['Na prezenty']);
  expect((await list(r, '&from=2026-12-11')).items.map((t) => t.description)).toEqual(['Od siebie']);
  expect((await list(r, '&q=oszcz')).items.map((t) => t.description)).toEqual(['Na prezenty']);
  expect((await list(r, '&sort=-category')).items[0]!.description).toBe('Na prezenty');

  await page.goto('/transactions');
  await expect(page.getByRole('row', { name: /Na prezenty/ })).toContainText('Na konto: Oszczędności');
  await expect(page.getByRole('row', { name: /Na prezenty/ })).toContainText('400,00 zł');
  await expect(page.getByRole('row', { name: /Na prezenty/ })).not.toContainText('−400');
  await expect(page.getByRole('row', { name: /Od siebie/ })).toHaveCount(0);
  await expect(page.locator('ui-stat').nth(2)).toContainText('4');
  await expect(page.getByText('Przelewy między Twoimi kontami (1)')).toBeVisible();
});

test('a person who does not see the other account sees a plain expense and never its name', async ({
  browser,
  baseURL,
}) => {
  const ola = await browser.newPage();
  const jan = await browser.newPage();
  await signUp(ola);
  await signUp(jan);
  const me = await json(ola.request, '/api/auth/me');
  const janId = await joinHousehold(jan, me.householdId, 'owner');
  const { daily, savings } = await twoAccounts(ola.request);
  await ola.request.patch(`/api/bank/accounts/${savings}`, { data: { name: 'Skarbonka Oli' } });
  await setLevel(janId, 'bank', savings, 'hidden');

  const seen = await row(jan.request, 'Na prezenty', `&account=${daily}`);
  expect(seen).toMatchObject({ transfer: false, transferAccountId: null, transferAccount: null });
  expect(await totals(jan.request, `account=${daily}`)).toMatchObject({ expenses: 450, transfers: 0 });
  expect(JSON.stringify(await list(jan.request))).not.toContain('Skarbonka');

  await jan.goto(`/transactions?account=${daily}`);
  await expect(jan.getByRole('row', { name: /Na prezenty/ })).not.toContainText('Na konto');
  await jan.getByRole('button', { name: 'Szczegóły: Na prezenty' }).click();
  const panel = jan.getByRole('dialog');
  await expect(panel.getByLabel('Kategoria lub konto docelowe')).toHaveValue('');
  await expect(panel).not.toContainText('Skarbonka');
  await expect(panel.locator('option', { hasText: 'Skarbonka' })).toHaveCount(0);

  const exported = (await json(jan.request, '/api/account/export')).tables.bank_tx.find(
    (t: { id: number }) => t.id === seen.id,
  );
  expect(exported).toMatchObject({ transfer: false, transfer_account_id: null, transfer_tx_id: null });

  const { client, call } = await mcp(baseURL!, await apiToken(jan.request));
  const found = await call('search_bank_transactions', { account: daily });
  expect(found.error).toBe(false);
  expect(JSON.stringify(found.data)).not.toContain('Skarbonka');
  expect(Number(found.data.totals.expenses)).toBe(450);
  await client.close();

  // Choosing it by hand answers as for an account that does not exist.
  const hidden = await jan.request.patch(`/api/bank/transactions/${seen.id}`, {
    data: { transfer: { accountId: savings } },
  });
  const missing = await jan.request.patch(`/api/bank/transactions/${seen.id}`, {
    data: { transfer: { accountId: 999_999_999 } },
  });
  expect(hidden.status()).toBe(404);
  expect(await hidden.json()).toEqual(await missing.json());
  await ola.close();
  await jan.close();
});

test('bulk marking with an account works and changes nothing when one row may not be changed', async ({
  browser,
}) => {
  const ola = await browser.newPage();
  const jan = await browser.newPage();
  await signUp(ola);
  await signUp(jan);
  const me = await json(ola.request, '/api/auth/me');
  const janId = await joinHousehold(jan, me.householdId, 'owner');
  const { daily, savings } = await twoAccounts(ola.request);
  const gifts = await categoryId(ola.request, 'Zakupy');
  const gift = await row(ola.request, 'Na prezenty', `&account=${daily}`);
  await ola.request.patch(`/api/bank/transactions/${gift.id}`, { data: { categoryId: gifts } });

  await ola.goto(`/transactions?account=${daily}`);
  await ola.getByRole('button', { name: 'Wybierz' }).click();
  await ola.getByRole('checkbox', { name: 'Zaznacz: Na prezenty' }).check();
  await ola.getByRole('checkbox', { name: 'Zaznacz: Lidl Przykładowo' }).check();
  await ola.getByLabel('Kategoria lub konto').selectOption({ label: 'Oszczędności' });
  await ola.getByRole('button', { name: 'Przypisz', exact: true }).click();
  await expect(ola.getByText('Oznaczone jako przelew między kontami: 2 transakcje.')).toBeVisible();
  expect(await row(ola.request, 'Od siebie', `&account=${savings}`)).toMatchObject({
    transfer: true,
    transferAccountId: daily,
  });
  expect(await row(ola.request, 'ZAKUP KARTA 1234')).toMatchObject({
    transfer: true,
    transferAccountId: savings,
  });

  await setLevel(janId, 'bank', savings, 'balance');
  const state = () =>
    sql(
      `SELECT id, transfer, transfer_account_id, transfer_tx_id FROM bank_tx
       WHERE account_id = ANY($1::bigint[]) ORDER BY id`,
      [[daily, savings]],
    );
  const before = await state();
  const interest = await row(ola.request, 'Odsetki');
  const lidl = await row(ola.request, 'ZAKUP KARTA 1234');
  const refused = await jan.request.post('/api/bank/transactions/bulk', {
    data: { ids: [lidl.id, interest.id], transfer: { accountId: null } },
  });
  expect(refused.status()).toBe(404);
  expect(await state()).toEqual(before);
  await ola.close();
  await jan.close();
});

test('a person who may not change the other account never changes its rows', async ({ browser }) => {
  const ola = await browser.newPage();
  const jan = await browser.newPage();
  await signUp(ola);
  await signUp(jan);
  const me = await json(ola.request, '/api/auth/me');
  const janId = await joinHousehold(jan, me.householdId, 'owner');
  const { daily, savings } = await twoAccounts(ola.request);
  await setLevel(janId, 'bank', savings, 'balance');
  const gift = await row(ola.request, 'Na prezenty', `&account=${daily}`);
  const back = await row(ola.request, 'Od siebie', `&account=${savings}`);
  const side = async (id = back.id) =>
    (
      await sql(
        `SELECT transfer, transfer_by, transfer_account_id::int, transfer_tx_id::int FROM bank_tx WHERE id = $1`,
        [id],
      )
    )[0];
  const shopping = await categoryId(ola.request, 'Zakupy');
  await ola.request.patch(`/api/bank/transactions/${gift.id}`, { data: { categoryId: shopping } });

  // Jan names the savings account, but its rows stay as they were, also after the next statement.
  const untouched = await side();
  expect(untouched).toMatchObject({ transfer: false });
  const chosen = await jan.request.patch(`/api/bank/transactions/${gift.id}`, {
    data: { transfer: { accountId: savings } },
  });
  expect(chosen.status()).toBe(200);
  expect(await row(jan.request, 'Na prezenty', `&account=${daily}`)).toMatchObject({
    transfer: true,
    transferAccountId: savings,
  });
  expect(await side()).toEqual(untouched);
  await uploadBank(
    ola.request,
    mbankFile([['2026-12-12', 'Wpłata', '', 400]], SAVINGS, 'oszczednosci-2.csv'),
  );
  const later = await row(ola.request, 'Wpłata', `&account=${savings}`);
  expect(await side(later.id)).toMatchObject({ transfer: false, transfer_tx_id: null });
  expect(await side(gift.id)).toMatchObject({ transfer: true, transfer_tx_id: null });
  expect(await side()).toEqual(untouched);

  // Ola pairs both sides; a category from Jan ends only his side.
  await ola.request.patch(`/api/bank/transactions/${gift.id}`, {
    data: { transfer: { accountId: savings } },
  });
  expect(await side()).toMatchObject({ transfer: true, transfer_tx_id: gift.id });
  const food = await categoryId(jan.request, 'Zakupy');
  await jan.request.patch(`/api/bank/transactions/${gift.id}`, { data: { categoryId: food } });
  expect(await row(jan.request, 'Na prezenty', `&account=${daily}`)).toMatchObject({ transfer: false });
  expect(await side()).toMatchObject({
    transfer: true,
    transfer_by: 'user',
    transfer_account_id: daily,
    transfer_tx_id: null,
  });
  await ola.close();
  await jan.close();
});

/** Three categories: one in an envelope, one known by its name without one, and none. */
async function looks(page: Page) {
  await signUp(page);
  const r = page.request;
  const { daily } = await twoAccounts(r);
  const me = await json(r, '/api/auth/me');
  const food = await categoryId(r, 'Jedzenie');
  const pay = await categoryId(r, 'Wynagrodzenie');
  await sql('DELETE FROM envelope_categories WHERE category_id = ANY($1::bigint[])', [[food, pay]]);
  const [{ id: envelope }] = await sql<{ id: number }>(
    `INSERT INTO envelopes (household_id, name, color, icon) VALUES ($1, $2, 3, 'car') RETURNING id`,
    [me.householdId, `Koperta ${randomUUID().slice(0, 4)}`],
  );
  await sql('INSERT INTO envelope_categories (category_id, envelope_id) VALUES ($1, $2)', [food, envelope]);
  const lidl = await row(r, 'ZAKUP KARTA 1234');
  const salary = await row(r, 'Pensja');
  await r.patch(`/api/bank/transactions/${lidl.id}`, { data: { categoryId: food } });
  await r.patch(`/api/bank/transactions/${salary.id}`, { data: { categoryId: pay } });
  const interest = await row(r, 'Odsetki');
  await r.patch(`/api/bank/transactions/${interest.id}`, { data: { categoryId: null } });
  // Two purchases in one kiosk; a choice for only one of them leaves the other for the panel to propose.
  const kiosk = [];
  for (const date of ['2026-11-20', '2026-11-21'])
    kiosk.push(
      (
        await (
          await r.post('/api/bank/transactions', {
            data: { accountId: daily, date, amount: -12, description: 'Kiosk Przykład' },
          })
        ).json()
      ).id,
    );
  await r.patch(`/api/bank/transactions/${kiosk[0]}`, { data: { categoryId: food, once: true } });
  await r.patch(`/api/bank/transactions/${kiosk[1]}`, { data: { categoryId: null } });
  return { daily };
}

async function expectLooks(at: Page | ReturnType<Page['locator']>, where: string) {
  const mark = (name: RegExp) =>
    at.locator('app-destination').filter({ hasText: name }).first().locator('ui-mark');
  await expect(mark(/Jedzenie/), where).toHaveAttribute('data-icon', 'car');
  await expect(mark(/Jedzenie/), where).toHaveAttribute('style', /--c: var\(--env-3\)/);
  await expect(mark(/Wynagrodzenie/), where).toHaveAttribute('data-icon', 'earnings');
  await expect(mark(/Wynagrodzenie/), where).toHaveAttribute('style', /--c: var\(--context\)/);
}

test('a category wears the icon and colour of its envelope on every list of bank transactions', async ({
  page,
}) => {
  await looks(page);
  await page.goto('/transactions');
  await expectLooks(page.locator('ui-table'), 'transactions');
  await expect(
    page.locator('td.dest app-destination').filter({ hasText: 'Bez kategorii' }).first().locator('ui-mark'),
  ).toHaveClass(/empty/);
  await expect(page.getByRole('row', { name: /Lidl/ }).locator('td.key')).toHaveClass(/down/);
  await expect(page.getByRole('row', { name: /Pensja|Firma/ }).locator('td.key')).toHaveClass(/up/);
  await expect(page.getByRole('row', { name: /Na prezenty/ }).locator('td.key')).not.toHaveClass(/up|down/);

  const panel = page.locator('app-assign-panel');
  await expect(panel.locator('ui-mark[data-icon="car"]').first()).toHaveAttribute('style', /--env-3/);
  await expect(panel.getByText('−12,00 zł').first()).toBeVisible();

  await page.request.put('/api/layout/dashboard', { data: { order: ['recent'], hidden: [] } });
  await page.goto('/');
  await expectLooks(page.getByTestId('recent'), 'dashboard');

  await page.goto('/import?from=bank');
  await page.locator('app-source-import input[type=file]').setInputFiles(
    mbankFile(
      [
        ['2026-12-20', 'ZAKUP KARTA 99', 'Lidl Przykładowo', -15],
        ['2026-12-21', 'Pensja', 'Firma Przykład', 100],
      ],
      DAILY,
      'nowy.csv',
    ),
  );
  await expectLooks(page.locator('app-bank-import ui-table'), 'preview');
});

test('amounts in green and red and the icons of categories keep their contrast', async ({
  page,
  browser,
}) => {
  await looks(page);
  const me = await json(page.request, '/api/auth/me');
  const accountId = (await json(page.request, '/api/bank/accounts'))[0].id;
  // One category in an envelope of each of the eight colours.
  for (let color = 0; color < 8; color++) {
    const name = `Kolor ${color}`;
    const c = (await (await page.request.post('/api/bank/categories', { data: { name } })).json()).id;
    const [{ id }] = await sql<{ id: number }>(
      `INSERT INTO envelopes (household_id, name, color, icon) VALUES ($1, $2, $3, 'gift') RETURNING id`,
      [me.householdId, `Koperta ${color}`, color],
    );
    await sql('INSERT INTO envelope_categories (category_id, envelope_id) VALUES ($1, $2)', [c, id]);
    await page.request.post('/api/bank/transactions', {
      data: { accountId, date: '2026-12-15', amount: -10 - color, description: name, categoryId: c },
    });
  }
  // Every row on the screen at once: only what is drawn can be measured.
  await page.setViewportSize({ width: 1280, height: 2400 });
  await page.goto('/transactions');
  await expect(page.locator('td.dest ui-mark[data-icon="gift"]')).toHaveCount(8);
  expect(await contrasts(browser, page, 'ui-table tbody', ':is(td.up, td.down) strong')).toEqual([]);
  expect(await contrasts(browser, page, 'ui-table tbody', 'td.dest ui-mark:not(.empty)', 3)).toEqual([]);
});

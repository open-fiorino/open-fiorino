import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { mbankFile, signUp, sql, upload, uploadBank, xtbFile } from './helpers';

const PASSWORD = 'correct-horse';
const FILE = xtbFile([['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']]);

async function newAccount(page: Page) {
  const email = `${randomUUID()}@example.com`;
  const r = await page.request.post('/api/auth/register', {
    data: { email, password: PASSWORD, name: 'Ola' },
  });
  expect(r.ok()).toBe(true);
  const user = await r.json();
  return { email, id: user.id as number, householdId: user.householdId as number };
}

async function rowsOf(householdId: number) {
  const [row] = await sql(
    `SELECT (SELECT count(*) FROM users WHERE household_id = $1)::int AS users,
            (SELECT count(*) FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
             WHERE a.household_id = $1)::int AS ops,
            (SELECT count(*) FROM bank_tx t JOIN bank_accounts a ON a.id = t.account_id
             WHERE a.household_id = $1)::int AS tx,
            (SELECT count(*) FROM loans WHERE household_id = $1)::int AS loans`,
    [householdId],
  );
  return row;
}

test('every step of the first run can be skipped', async ({ page }) => {
  await newAccount(page);
  await page.goto('/start');
  await page.getByRole('link', { name: 'Pomiń' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto('/start');
  await page.getByRole('button', { name: /Oszczędzanie/ }).click();
  await page.getByRole('button', { name: 'Dalej' }).click();
  await expect(page.getByRole('heading', { name: 'Skąd masz plik?' })).toBeVisible();
  await page.getByRole('link', { name: 'Pomiń' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto('/start');
  await page.getByLabel('Nazwa domu').fill('Dom nad rzeką');
  await page.getByRole('button', { name: /Kredyty/ }).click();
  await page.getByRole('button', { name: 'Dalej' }).click();
  await expect(page).toHaveURL(/\/loans\/new$/);
  await expect(page.getByText('Dom nad rzeką').first()).toBeVisible();
});

test('settings change the name and the household', async ({ page }) => {
  await newAccount(page);
  await page.goto('/settings/account');
  await page.getByLabel('Imię').fill('Ala');
  await page.getByLabel('Imię').press('Tab');
  await expect(page.getByText('Zapisane.')).toBeVisible();
  await page.getByLabel('Nazwa domu').fill('Mieszkanie');
  // The reload would cut off a save still on its way.
  await Promise.all([
    page.waitForResponse((r) => r.request().method() === 'PATCH' && r.ok()),
    page.getByLabel('Nazwa domu').press('Tab'),
  ]);
  await page.reload();
  await expect(page.getByLabel('Imię')).toHaveValue('Ala');
  await expect(page.getByLabel('Nazwa domu')).toHaveValue('Mieszkanie');
});

test('a new envelope is at once a category of the transactions; the old address of rules leads to envelopes', async ({
  page,
}) => {
  await signUp(page);
  const month = new Date().toISOString().slice(0, 7);
  await uploadBank(page.request, mbankFile([[`${month}-01`, 'Karma', 'Sklep', -20]]));
  await page.goto('/transactions/rules');
  await expect(page).toHaveURL(/\/envelopes$/);
  await page.getByRole('button', { name: 'Nowa koperta' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Nazwa').fill('Zwierzęta');
  await form.getByLabel('Kwota na miesiąc').fill('150');
  await form.getByRole('button', { name: 'Dodaj' }).click();
  await expect(page.getByText('Dodane: Zwierzęta.')).toBeVisible();
  await page
    .getByRole('navigation', { name: 'Główna nawigacja' })
    .getByRole('link', { name: 'Transakcje' })
    .click();
  await page.getByRole('button', { name: /^Szczegóły: Karma/ }).click();
  await page.getByRole('dialog').getByLabel('Kategoria', { exact: true }).selectOption('Zwierzęta');
});

test('changing the password ends the other sessions', async ({ page, browser }) => {
  const { email } = await newAccount(page);
  const other = await browser.newPage();
  await other.request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect((await other.request.get('/api/auth/me')).status()).toBe(200);

  await page.goto('/settings/account');
  await page.getByRole('button', { name: 'Hasło' }).click();
  await page.getByLabel('Obecne hasło').fill('wrong-password');
  await page.getByLabel('Nowe hasło').fill('battery-staple');
  await page.getByRole('button', { name: 'Zmień hasło' }).click();
  await expect(page.getByText('Nieprawidłowe hasło.')).toBeVisible();
  expect((await other.request.get('/api/auth/me')).status()).toBe(200);

  await page.getByLabel('Obecne hasło').fill(PASSWORD);
  await page.getByRole('button', { name: 'Zmień hasło' }).click();
  await expect(page.locator('main').getByText(/Hasło zmienione/)).toBeVisible();

  expect((await other.request.get('/api/auth/me')).status()).toBe(401);
  expect((await page.request.get('/api/auth/me')).status()).toBe(200);
  const old = await other.request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(old.status()).toBe(401);
  const fresh = await other.request.post('/api/auth/login', { data: { email, password: 'battery-staple' } });
  expect(fresh.status()).toBe(200);
  await other.close();
});

test('the data download holds everything of the user and no secrets', async ({ page }) => {
  await newAccount(page);
  await upload(page.request, FILE);
  await uploadBank(page.request, mbankFile([['2024-02-01', 'Zakupy', 'Sklep', -20]]));
  await page.request.post('/api/auth/tokens', { data: { name: 'Agent', password: 'correct-horse' } });
  await page.goto('/settings/account');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Pobierz swoje dane' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^bilans-\d{4}-\d{2}-\d{2}\.json$/);
  const text = await (await download.createReadStream()).toArray();
  const data = JSON.parse(Buffer.concat(text).toString('utf8'));
  expect(data.user.name).toBe('Ola');
  expect(data.tables.broker_ops).toHaveLength(1);
  expect(data.tables.bank_tx).toHaveLength(1);
  expect(data.tables.api_tokens[0].name).toBe('Agent');
  expect(data.tables.sessions).toBeUndefined();
  expect(JSON.stringify(data)).not.toMatch(/_hash|user_id/);
});

test('deleting the account needs the password and removes only that user @phone', async ({
  page,
  browser,
}) => {
  const other = await browser.newPage();
  const keep = await newAccount(other);
  await upload(other.request, FILE);
  const me = await newAccount(page);
  await upload(page.request, FILE);
  await uploadBank(page.request, mbankFile([['2024-02-01', 'Zakupy', 'Sklep', -20]]));
  await page.request.post('/api/loans', {
    data: { name: 'Dom', amount: 1000, firstDue: '2024-01-15', months: 12, rate: 5, kind: 'equal' },
  });
  expect(await rowsOf(me.householdId)).toEqual({ users: 1, ops: 1, tx: 1, loans: 1 });

  await page.goto('/settings/account');
  await page.getByRole('button', { name: 'Usuń konto', exact: true }).click();
  await page.getByRole('dialog').getByLabel('Hasło').fill('wrong-password');
  await page.getByRole('button', { name: 'Usuń konto na zawsze' }).click();
  await expect(page.getByText('Nieprawidłowe hasło.')).toBeVisible();
  expect((await rowsOf(me.householdId)).users).toBe(1);

  await page.getByRole('dialog').getByLabel('Hasło').fill(PASSWORD);
  await page.getByRole('button', { name: 'Usuń konto na zawsze' }).click();
  await expect(page).toHaveURL(/sign-in/);
  expect(await rowsOf(me.householdId)).toEqual({ users: 0, ops: 0, tx: 0, loans: 0 });
  expect(await rowsOf(keep.householdId)).toEqual({ users: 1, ops: 1, tx: 0, loans: 0 });
  expect((await other.request.get('/api/auth/me')).status()).toBe(200);
  await other.close();
});

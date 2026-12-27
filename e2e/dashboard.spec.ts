import { expect, type Page, test } from '@playwright/test';
import { joinHousehold, mbankFile, noSidewaysScroll, signUp, upload, uploadBank, xtbFile } from './helpers';

const local = (d: Date) => d.toLocaleDateString('sv-SE');
const now = new Date();
const firstOfMonth = local(new Date(now.getFullYear(), now.getMonth(), 1));
// Old for ten days: an old statement shows for 30 days.
const longAgo = local(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 40));

async function seed(page: Page) {
  await signUp(page);
  const statement = mbankFile([
    [firstOfMonth, 'BIEDRONKA 1234', '', -300],
    [firstOfMonth, 'ORLEN STACJA 12', '', -100],
    [firstOfMonth, 'Galeria Przykład', '', -64],
    [firstOfMonth, 'Zakupy przykładowe', '', -150],
  ]);
  expect((await uploadBank(page.request, statement)).ok()).toBe(true);
  const old = mbankFile(
    [[longAgo, 'LIDL 22', '', -40]],
    '22 1140 2004 0000 3002 0000 0002',
    'oszczednosciowe.csv',
  );
  expect((await uploadBank(page.request, old)).ok()).toBe(true);

  const envelope = await page.request.post('/api/envelopes', {
    data: {
      month: firstOfMonth.slice(0, 7),
      name: 'Jedzenie',
      amount: 1000,
    },
  });
  expect(envelope.ok()).toBe(true);

  const loan = await page.request.post('/api/loans', {
    data: {
      name: 'Hipoteka',
      bank: 'Bank Przykład',
      amount: 300000,
      firstDue: '2024-01-10',
      months: 360,
      rate: 7,
      kind: 'equal',
    },
  });
  expect(loan.ok()).toBe(true);

  const xtb = xtbFile([
    ['Deposit', null, '2024-01-02T08:00:00', 5000, 'Blik'],
    ['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ]);
  expect((await upload(page.request, xtb)).ok()).toBe(true);
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
}

test('a new account gets a dashboard that says what to do first @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/');
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: /^Dzień dobry/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Od czego zaczniemy?' })).toBeVisible();
  await expect(page.getByText('Wszystko zrobione')).toBeHidden();
  await noSidewaysScroll(page);

  await page.getByRole('link', { name: 'Dodaj kredyt' }).click();
  await expect(page).toHaveURL(/\/loans\/new$/);
});

test('every number on the dashboard matches the screen it leads to @phone', async ({ page }) => {
  await seed(page);
  await page.goto('/dashboard');
  const budget = page.getByTestId('budget');
  await expect(budget.locator('.big')).toHaveText(/^700\szł$/);
  await expect(page.locator('main .big')).toHaveCount(1);
  await expect(budget).toContainText(/\d+\szł dziennie do końca|Wystarczy, jeśli zejdziesz do/);
  await noSidewaysScroll(page);

  const amount = async (row: string) =>
    (await page.getByTestId(row).locator('.sum strong').textContent())!.trim();
  const debt = await amount('loans');
  const value = (await page.getByTestId('portfolio').getByTestId('value').textContent())!.trim();
  const todo = page.getByTestId('todo');
  await expect(todo.getByText(/^Wyciąg: .*0002/)).toBeVisible();
  await expect(todo.getByRole('listitem')).toHaveCount(3);
  await todo.getByRole('button', { name: /^Jeszcze \d/ }).click();
  const { pool } = (await (await page.request.get('/api/dashboard')).json()).budget;
  const said = await todo.getByText(/^Rozdzielone za dużo o/).innerText();
  expect(Number(said.replace(/\D/g, ''))).toBe(Math.ceil(-pool));
  await expect(todo.getByText(/3\swydatki poza kopertami/)).toBeVisible();
  // Shown to those who want them, not from the start.
  await expect(page.getByTestId('recent')).toHaveCount(0);

  await budget.getByRole('link', { name: /Jedzenie/ }).click();
  await expect(page).toHaveURL(/\/envelopes/);
  await expect(page.getByRole('dialog', { name: 'Jedzenie' })).toContainText(/700,00\szł/);

  await page.goto('/dashboard');
  await todo.getByRole('button', { name: /^Jeszcze \d/ }).click();
  await todo.getByRole('link', { name: 'Przypisz' }).click();
  await expect(page.getByRole('dialog', { name: 'Do której koperty?' })).toBeVisible();
  await expect(page).toHaveURL(/\/envelopes\?/);

  // The whole row leads to its screen.
  await page.goto('/dashboard');
  await page.getByTestId('loans').click();
  await expect(page).toHaveURL(/\/loans$/);
  await expect(page.locator('ui-stat', { hasText: 'Do spłaty' })).toBeVisible();
  const { balance } = (await (await page.request.get('/api/dashboard')).json()).loans;
  expect(debt).toMatch(/\szł$/);
  expect(Number(debt.replace(/[^\d]/g, ''))).toBe(Math.round(balance));

  await page.goto('/dashboard');
  await page.getByTestId('portfolio').getByRole('link', { name: 'Inwestycje' }).click();
  // The dashboard rounds; the screen of investments has grosze.
  const { value: exact } = (await (await page.request.get('/api/dashboard')).json()).investments;
  expect(Number(value.replace(/[^\d]/g, ''))).toBe(Math.round(exact));
  const grosze = exact
    .toFixed(2)
    .replace(/\B(?=(\d{3})+\.)/g, '\\s')
    .replace('.', ',');
  await expect(page.locator('ui-stat', { hasText: 'Wartość dziś' })).toContainText(new RegExp(grosze));
});

test('the api agrees with the accounts and the portfolio', async ({ page }) => {
  await seed(page);
  const d = await (await page.request.get('/api/dashboard')).json();
  const accounts = await (await page.request.get('/api/bank/accounts')).json();
  const portfolio = await (await page.request.get('/api/investments/portfolio')).json();
  const bank = accounts.reduce((s: number, a: { balance: number | null }) => s + (a.balance ?? 0), 0);
  expect(d.accounts.balance).toBeCloseTo(bank, 2);
  expect(d.investments.value).toBe(portfolio.totals.value);
  expect(d.todo).toMatchObject({ uncategorized: 2, noEnvelope: 3, noPrices: [] });
});

test('a short card leaves no hole: the next one starts right under it', async ({ page }) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([['2026-12-01', 'BIEDRONKA', '', -50]]));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/dashboard');
  await expect(page.locator('.cards.packed')).toBeVisible();
  const gaps = () =>
    page.locator('.cards > *').evaluateAll((cards) => {
      const boxes = cards.map((c) => c.getBoundingClientRect());
      return boxes.flatMap((b) => {
        const above = boxes.filter((a) => a.left === b.left && a.bottom <= b.top);
        return above.length ? [Math.round(b.top - Math.max(...above.map((a) => a.bottom)))] : [];
      });
    });
  await expect.poll(async () => (await gaps()).every((g) => g >= 20 && g <= 22)).toBe(true);
});

test('to-dos count only what the person may fix: not another adult’s own account', async ({ browser }) => {
  const [owner, manager] = await Promise.all([browser.newPage(), browser.newPage()]);
  await signUp(owner);
  await signUp(manager);
  const me = await (await owner.request.get('/api/auth/me')).json();
  await joinHousehold(manager, me.householdId, 'importer');
  expect(
    (await uploadBank(owner.request, mbankFile([[firstOfMonth, 'Zakup Przykład 77', '', -30]]))).ok(),
  ).toBe(true);
  const xtb = xtbFile([['Stock purchase', 'BRAK.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 2 @ 50']]);
  expect((await upload(owner.request, xtb)).ok()).toBe(true);
  await expect
    .poll(async () => (await (await owner.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);

  const dashboard = async (p: Page) => (await (await p.request.get('/api/dashboard')).json()).todo;
  expect(await dashboard(owner)).toMatchObject({ uncategorized: 1, noPrices: ['BRAK.PL'] });
  expect(await dashboard(manager)).toMatchObject({ uncategorized: 0, noPrices: [] });

  await owner.goto('/dashboard');
  await expect(owner.getByTestId('todo').getByText(/1\swydatek bez kategorii/)).toBeVisible();
  await owner
    .getByTestId('todo')
    .getByRole('button', { name: /^Jeszcze/ })
    .click();
  await expect(owner.getByTestId('todo').getByText('Bez aktualnych cen: BRAK.PL')).toBeVisible();
  await manager.goto('/dashboard');
  await expect(manager.getByText(/bez kategorii|Bez aktualnych cen/)).toHaveCount(0);
  await owner.close();
  await manager.close();
});

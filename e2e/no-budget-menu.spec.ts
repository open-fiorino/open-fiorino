import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { joinHousehold, mbankFile, uploadBank } from './helpers';
import { seedIds, SCREENS, viewAt } from './seed';

const month = new Date().toISOString().slice(0, 7);
const noBudget = (page: Page, data: Record<string, unknown> = {}) =>
  page.request.put('/api/savings', { data: { budget: 'none', ...data } });
const menu = (page: Page) => page.getByRole('navigation', { name: 'Główna nawigacja' });
const bar = (page: Page) => page.getByRole('navigation', { name: 'Nawigacja', exact: true });
/** Screens of a budget, of payments and the choice of the budget: they may name envelopes and categories. */
const HIDDEN = ['/budget', '/envelopes', '/savings/50-30-20', '/savings?method=503020', '/bills'];
const WORDS = /kategor|koper[tc]/i;

async function person(browser: Browser, name: string) {
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name },
  });
  expect(r.ok()).toBe(true);
  const me = await r.json();
  return { page, householdId: me.householdId as number };
}

const signUpAs = async (page: Page) => {
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name: 'Ola' },
  });
  expect(r.ok()).toBe(true);
};

async function seed(page: Page) {
  await uploadBank(
    page.request,
    mbankFile([
      [`${month}-02`, 'Kino Luna bilety', '', -42.5],
      [`${month}-01`, 'Wynagrodzenie', 'Firma Przykład', 3000],
    ]),
  );
  await page.request.post('/api/envelopes', { data: { month, name: 'Kino i wyjścia', amount: 200 } });
}

async function openSearch(page: Page) {
  await page.locator('app-shell main').waitFor({ state: 'attached' });
  const more = bar(page).getByRole('button', { name: 'Więcej' });
  if (await more.isVisible()) {
    await more.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Szukaj', exact: true }).click();
  } else {
    await page.keyboard.press('Control+k');
  }
  return page.getByRole('combobox', { name: /Ekran, transakcja/ });
}

test('a walk over every screen without a budget finds no budget, envelope or category', async ({ page }) => {
  test.setTimeout(240_000);
  const ids = await seedIds(page);
  expect((await noBudget(page)).ok()).toBe(true);
  for (const view of SCREENS.map((v) => viewAt(v, ids))) {
    if (HIDDEN.some((h) => view === h || view.startsWith(`${h}/`) || view.startsWith(`${h}?`))) continue;
    await page.goto(view);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(page.locator('ui-skeleton')).toHaveCount(0);
    await expect(
      page.locator('a[href^="/budget"], a[href^="/envelopes"], a[href^="/savings/50-30-20"]'),
      view,
    ).toHaveCount(0);
    const text = await page.evaluate(() => {
      const copy = document.body.cloneNode(true) as HTMLElement;
      copy.querySelector('[data-testid="budget-way"]')?.remove();
      document.body.append(copy);
      copy.style.position = 'absolute';
      const t = copy.innerText;
      copy.remove();
      return t;
    });
    expect(text.match(WORDS), view).toBeNull();
  }
});

test('the menu, the phone menu and the search without a budget, with payments off and on', async ({
  page,
}) => {
  await signUpAs(page);
  await seed(page);
  await noBudget(page);
  for (const bills of [false, true]) {
    await page.request.put('/api/savings', { data: { bills } });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/accounts');
    const entries = ['Konta', ...(bills ? ['Płatności'] : []), 'Ustawienia'];
    await expect(menu(page).locator('section[data-pillar="saving"] .line a:not(.head)')).toHaveText(entries);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/accounts');
    await bar(page).getByRole('link', { name: 'Oszczędzanie' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByRole('heading', { level: 2 })).toHaveText('Oszczędzanie');
    await expect(sheet.getByRole('link', { name: 'Konta', exact: true })).toBeVisible();
    for (const gone of ['Budżet', 'Koperty', '50/30/20', 'Transakcje'])
      await expect(sheet.getByRole('link', { name: gone, exact: true })).toHaveCount(0);
    await expect(sheet.getByRole('link', { name: 'Płatności', exact: true })).toHaveCount(bills ? 1 : 0);
    await page.keyboard.press('Escape');
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/accounts');
  const box = await openSearch(page);
  await box.fill('kino');
  const results = page.getByRole('listbox', { name: 'Wyniki wyszukiwania' });
  await expect(results.getByRole('group', { name: 'Transakcje' }).getByRole('option')).toHaveText([
    /Kino Luna bilety/,
  ]);
  await expect(results.getByRole('group', { name: 'Koperty' })).toHaveCount(0);
  for (const [q, screen] of [
    ['koperty', 'Koperty'],
    ['budżet', 'Budżet'],
    ['50/30', '50/30/20'],
    ['transakcje', 'Transakcje'],
  ]) {
    await box.fill(q);
    await expect(results.getByRole('option', { name: screen, exact: true })).toHaveCount(0);
  }
});

test('"Konta" leads to all transactions and stays the current entry there', async ({ page }) => {
  await signUpAs(page);
  await seed(page);
  await noBudget(page);
  await page.goto('/accounts');
  await page.getByRole('main').getByRole('link', { name: 'Wszystkie transakcje' }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByText('Kino Luna bilety')).toBeVisible();
  await expect(menu(page).getByRole('link', { name: 'Konta' })).toHaveAttribute('aria-current', 'page');
});

test('hidden addresses open and offer to switch on; a person who may not write sees no button', async ({
  page,
  browser,
}) => {
  await signUpAs(page);
  const me = await (await page.request.get('/api/auth/me')).json();
  await seed(page);
  await noBudget(page);
  const viewer = await person(browser, 'Ela');
  await joinHousehold(viewer.page, me.householdId, 'viewer');

  for (const [path, button] of [
    ['/budget', 'Włącz koperty'],
    ['/budget/spending', 'Włącz koperty'],
    ['/bills', 'Włącz płatności'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByTestId('method-off')).toBeVisible();
    await expect(page.getByTestId('method-off').getByRole('button', { name: button })).toBeVisible();
    await viewer.page.goto(path);
    await expect(viewer.page.getByTestId('method-off')).toBeVisible();
    await expect(viewer.page.getByTestId('method-off').getByRole('button')).toHaveCount(0);
  }
  for (const path of ['/envelopes', '/savings/50-30-20']) {
    await page.goto(path);
    await expect(
      page
        .getByRole('main')
        .getByRole('button', { name: /^Włącz/ })
        .first(),
    ).toBeVisible();
    await viewer.page.goto(path);
    await expect(viewer.page.locator('app-shell main h1')).toBeVisible();
    await expect(viewer.page.getByRole('main').getByRole('button', { name: /^Włącz/ })).toHaveCount(0);
  }

  await page.goto('/bills');
  await page.getByTestId('method-off').getByRole('button', { name: 'Włącz płatności' }).click();
  await expect(page.getByTestId('method-off')).toHaveCount(0);
  await expect(menu(page).getByRole('link', { name: 'Płatności', exact: true })).toBeVisible();

  await page.goto('/budget');
  await page.getByTestId('method-off').getByRole('button', { name: 'Włącz koperty' }).click();
  await expect(page.getByTestId('method-off')).toHaveCount(0);
  await expect(menu(page).getByRole('link', { name: 'Budżet' })).toBeVisible();
  expect((await (await page.request.get('/api/savings')).json()).methods.budget).toBe('envelopes');
});

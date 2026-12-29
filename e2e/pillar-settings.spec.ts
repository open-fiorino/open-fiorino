import { expect, type Page } from '@playwright/test';
import { joinHousehold, noSidewaysScroll, signUp, upload, xtbFile } from './helpers';
import { reliefAccount } from './relief.helpers';
import { onDay } from './on-day';

/** The story is told on 2026-12-20. */
const test = onDay('2026-12-20');

const HISTORY: Parameters<typeof xtbFile>[0] = [
  ['Deposit', null, '2024-01-02T08:00:00', 20000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ['Stock purchase', 'ETFW.PL', '2024-01-02T10:00:00', -3000, 'OPEN BUY 30 @ 100.00'],
];

async function settled(page: Page) {
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
}

const row = (page: Page, name: RegExp) => page.getByRole('button', { name });

test('each row of Investing changes its value, and the screen that uses it shows the new one @phone', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-12-20T10:00:00'));
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await reliefAccount(page.request, 'ikze', [{ type: 'deposit', date: '2026-03-02', amount: 2_000 }]);
  await settled(page);
  await page.goto('/investments/settings');
  await expect(page.getByRole('heading', { name: 'Ustawienia', level: 1 })).toBeVisible();
  const dialog = page.getByRole('dialog');

  await row(page, /^Cel inwestycyjny/).click();
  await dialog.getByLabel('Ile chcesz mieć').fill('200000');
  await dialog.getByLabel('Do kiedy').fill('2031-12');
  await dialog.getByLabel(/^Wpłata/).fill('1500');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, /^Cel inwestycyjny/)).toContainText(/200\s000\s*zł, grudzień 2031/);

  await row(page, /^Plan portfela/).click();
  for (const [name, value] of [
    ['Akcje, %', '70'],
    ['Fundusze, %', '20'],
    ['Obligacje, %', '0'],
    ['Gotówka, %', '10'],
  ] as const)
    await dialog.getByLabel(name).fill(value);
  await dialog.getByRole('button', { name: 'Zapisz plan' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, /^Plan portfela/)).toContainText('akcje 70%, fundusze 20%, gotówka 10%');

  await row(page, /^Fundusz rynku/).click();
  await dialog.getByLabel('Symbol w Yahoo Finance').fill('IWDA.AS');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, /^Fundusz rynku/)).toContainText('IWDA.AS');

  await expect(row(page, /^Klasa i region/)).toContainText('Nie ustawiono');
  await row(page, /^Klasa i region/).click();
  await dialog.getByLabel('Spółka lub fundusz').selectOption({ label: 'ETFW.WA (test)' });
  await dialog.getByLabel('Region').selectOption({ label: 'Cały świat' });
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, /^Klasa i region/)).toContainText('1 spółka lub fundusz');

  const accounts = page.getByTestId('account-settings');
  await expect(accounts.getByRole('button', { name: /^Konto IKZE/ })).toContainText('IKZE');
  await accounts.getByRole('button', { name: /^Konto IKZE/ }).click();
  await dialog.getByLabel('Nazwa konta').fill('IKZE Oli');
  await dialog.getByRole('button', { name: 'Zapisz konto' }).click();
  await expect(dialog).toBeHidden();
  await expect(accounts.getByRole('button', { name: /^IKZE Oli/ })).toBeVisible();

  await expect(row(page, /^Podatek i firma/)).toContainText('Nie ustawiono');
  await row(page, /^Podatek i firma/).click();
  await dialog.getByLabel('Stawka podatku').selectOption({ label: '32% (drugi próg)' });
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog).toBeHidden();
  await expect(row(page, /^Podatek i firma/)).toContainText('skala, 32%');
  await noSidewaysScroll(page);

  // The screens that use them show the new values.
  await page.goto('/investments');
  await expect(page.getByTestId('goal')).toContainText(/200\s000\s*zł/);
  await page.getByRole('button', { name: 'Opcje wykresu' }).click();
  await page.getByLabel('Porównaj z rynkiem').check();
  await expect(page.getByText(/Rynek: IWDA\.AS/).first()).toBeVisible();
  await page.goto('/investments/assets?view=mix');
  await expect(page.getByRole('list', { name: 'Regiony' }).getByText('Cały świat')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zmień plan' })).toBeVisible();
  await page.goto('/investments/accounts');
  const ikze = page.locator('app-limit-card[kind="ikze"]');
  await expect(ikze).toContainText('IKZE Oli');
  await expect(ikze).toContainText('(stawka 32%)');
});

test('with nothing set yet each row says so and opens its window @phone', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-20T10:00:00'));
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { investing: true, tax: true } });
  await page.goto('/investments/settings');
  const dialog = page.getByRole('dialog');
  for (const [name, heading] of [
    [/^Cel inwestycyjny/, 'Cel inwestycyjny'],
    [/^Plan portfela/, 'Plan portfela'],
    [/^Nie ma jeszcze kont/, 'Dodaj konto'],
    [/^Podatek i firma/, 'Podatek i firma'],
  ] as const) {
    const button = row(page, name);
    if (heading !== 'Dodaj konto') await expect(button).toContainText('Nie ustawiono');
    await button.click();
    await expect(dialog.getByRole('heading', { name: heading })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
  // Without a share or a fund there is nothing to give a class.
  const noted = page.getByTestId('portfolio-settings').locator('app-setting-row').nth(3);
  await expect(noted).toContainText('Najpierw kup spółkę lub fundusz');
  await expect(noted.getByRole('button')).toHaveCount(0);
  await noSidewaysScroll(page);
});

test('an add-on switched off is switched on again from the settings of its pillar @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', {
    data: { investing: true, loans: true, tax: false, business: false },
  });
  const menu = page.getByRole('navigation', { name: 'Główna nawigacja' });
  await page.goto('/loans/settings');
  await expect(page.getByRole('heading', { name: 'Ustawienia', level: 1 })).toBeVisible();
  await page.getByRole('checkbox', { name: /^Firmy/ }).check();
  await expect(page.getByText('Firmy: włączone.')).toBeVisible();
  await page.goto('/investments/settings');
  await page.getByRole('checkbox', { name: /^Pokazuj podatki/ }).check();
  await expect(page.getByText('Podatki: włączone.')).toBeVisible();
  if (page.viewportSize()!.width > 500) {
    await expect(menu.getByRole('link', { name: 'Podatki' })).toBeVisible();
  }
  const layout = await (await page.request.get('/api/layout')).json();
  expect(layout.features.tax.on && layout.features.business.on).toBe(true);
  // Switched off, the values stay and come back.
  await page.request.put('/api/tax/relief/2026/settings', {
    data: { form: 'linear', rate: 19, business: false },
  });
  await page.clock.setFixedTime(new Date('2026-12-20T10:00:00'));
  await page.reload();
  await expect(row(page, /^Podatek i firma/)).toContainText('liniowy, 19%');
  await page.getByRole('checkbox', { name: /^Pokazuj podatki/ }).uncheck();
  await expect(row(page, /^Podatek i firma/)).toHaveCount(0);
  const reminders = page.getByTestId('investing-reminders');
  await expect(reminders.getByLabel(/wpłaty na IKE/)).toHaveCount(0);
  await expect(reminders.getByLabel(/zeznania rocznego/)).toHaveCount(0);
  await expect(reminders.getByLabel(/Twojej ceny/)).toBeVisible();
  await page.getByRole('checkbox', { name: /^Pokazuj podatki/ }).check();
  await expect(row(page, /^Podatek i firma/)).toContainText('liniowy, 19%');
});

test('a viewer and a child see the values of the settings without controls, and switch their own @phone', async ({
  page,
  browser,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { investing: true, loans: true, tax: true } });
  const goal = await page.request.put('/api/investments/goal', {
    data: { amount: 50000, month: '2030-06', monthly: 500, yearly: 0 },
  });
  expect(goal.ok(), await goal.text()).toBe(true);
  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  for (const role of ['viewer', 'child'] as const) {
    const context = await browser.newContext({ viewport: page.viewportSize() });
    const p = await context.newPage();
    await signUp(p);
    await joinHousehold(p, householdId, role);
    await p.request.patch('/api/layout/features', { data: { investing: true, loans: true, tax: true } });
    await p.goto('/investments/settings');
    const portfolio = p.getByTestId('portfolio-settings');
    // A child knows nothing of the goal of the home.
    await expect(p.getByText(/50\s000\s*zł, czerwiec 2030/)).toHaveCount(role === 'viewer' ? 1 : 0);
    await expect(portfolio.getByText('Plan portfela')).toBeVisible();
    await expect(portfolio.getByRole('button')).toHaveCount(0);
    await expect(p.getByTestId('account-settings').getByRole('button')).toHaveCount(0);
    await expect(p.getByRole('button', { name: /^Podatek i firma/ })).toHaveCount(0);
    const reminders = p.getByTestId('investing-reminders');
    await reminders.getByLabel(/zeznania rocznego/).click();
    await expect(reminders.locator('ui-notice')).toContainText('Nie przypomnimy');
    await p.getByRole('checkbox', { name: /^Pokazuj podatki/ }).uncheck();
    await expect(p.getByText('Podatki: wyłączone.')).toBeVisible();
    await noSidewaysScroll(p);

    await p.goto('/loans/settings');
    await p
      .getByTestId('debt-reminders')
      .getByLabel(/zbliża się rata kredytu/)
      .click();
    await expect(p.getByTestId('debt-reminders').locator('ui-notice')).toContainText('Nie przypomnimy');
    const off = (await (await p.request.get('/api/reminders?day=2026-12-20')).json()).off.sort();
    expect(off, role).toEqual(['loan', 'pit']);
    await context.close();
  }
  // Their choices are theirs alone.
  expect((await (await page.request.get('/api/reminders?day=2026-12-20')).json()).off).toEqual([]);
  expect((await (await page.request.get('/api/layout')).json()).features.tax.on).toBe(true);
});

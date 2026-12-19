import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signUp } from './helpers';

const DAY = '2026-12-20';
const at = (page: Page, day = DAY) => page.clock.setFixedTime(new Date(`${day}T10:00:00`));

interface Due {
  key: string;
  kind: string;
  text: string;
}
const due = async (page: Page, day: string): Promise<Due[]> =>
  (await (await page.request.get(`/api/reminders?day=${day}`)).json()).due;

const ikeAccount = (page: Page) =>
  page.request.post('/api/investments/operations', {
    data: {
      newAccount: { name: 'IKE Ola', broker: 'other', wrapper: 'ike' },
      items: [{ type: 'deposit', date: '2026-03-01', amount: 1000 }],
    },
  });

test('a reminder shows on its day and can be put off or closed @phone', async ({ page, isMobile }) => {
  await signUp(page);
  await at(page);
  await page.goto('/settings');
  const card = page.locator('#przypomnienia');
  for (const [title, day] of [
    ['Zapłacić za przedszkole', DAY],
    ['Oddać książki do biblioteki', DAY],
    ['Kupić choinkę', '2026-12-21'],
  ]) {
    await card.getByLabel('O czym przypomnieć').fill(title);
    await card.getByLabel('Dzień').fill(day);
    await card.getByRole('button', { name: 'Dodaj przypomnienie' }).click();
    await expect(card.getByTestId('own-reminders')).toContainText(title);
  }

  await page.goto('/dashboard');
  const list = page.getByTestId('reminders');
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list).toContainText('Zapłacić za przedszkole');
  await expect(list).not.toContainText('Kupić choinkę');
  const count = page.getByTestId(isMobile ? 'bar-reminders' : 'menu-reminders');
  await expect(count).toContainText('2');

  await list.getByRole('button', { name: 'Odłóż na jutro: Zapłacić za przedszkole' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await list.getByRole('button', { name: 'Zamknij: Oddać książki do biblioteki' }).click();
  await expect(list).toBeHidden();
  await expect(count).toBeHidden();

  // Tomorrow the put off one is back, next to the one for that day; the closed one is gone for good.
  expect((await due(page, '2026-12-21')).map((r) => r.text)).toEqual([
    'Kupić choinkę',
    'Zapłacić za przedszkole',
  ]);
});

test('reminders made from data come on their days and each kind can be switched off', async ({ page }) => {
  await signUp(page);
  expect((await ikeAccount(page)).ok()).toBe(true);
  expect(
    (
      await page.request.post('/api/bills', {
        data: { name: 'Prąd', amount: 120.5, cycle: 'monthly', anchor: '2026-12-23', accountId: null },
      })
    ).status(),
  ).toBe(201);

  expect((await due(page, '2026-12-10')).map((r) => r.key)).toEqual([]);
  expect((await due(page, '2026-12-19')).map((r) => r.key)).toEqual(['ike:2026']);
  const twoDays = await due(page, DAY);
  expect(twoDays.map((r) => r.text)).toEqual([
    'Do 31 grudnia wpłaty na IKE za 2026',
    'Płatność Prąd: 120,50 zł, 23 grudnia',
  ]);
  expect((await due(page, '2027-04-20')).map((r) => r.text)).toContain(
    'Zeznanie roczne i podatek za 2026 do 30 kwietnia',
  );

  expect((await page.request.put('/api/reminders/kinds', { data: { off: ['ike', 'payment'] } })).ok()).toBe(
    true,
  );
  expect(await due(page, '2026-12-21')).toEqual([]);
  expect((await due(page, '2027-04-20')).map((r) => r.kind)).toEqual(['pit']);
});

test('each pillar has its own reminder options, kept after a reload', async ({ page }) => {
  await signUp(page);
  const options = page.getByRole('group', { name: 'Przypominaj, gdy' });
  await page.goto('/settings/savings');
  await expect(options.getByRole('checkbox')).toHaveCount(2);
  await page.goto('/settings/debts');
  await options.getByLabel(/zbliża się rata kredytu/).uncheck();
  await expect(page.getByText('Nie przypomnimy, gdy zbliża się rata kredytu.')).toBeVisible();
  await page.reload();
  await expect(options.getByLabel(/zbliża się rata kredytu/)).not.toBeChecked();
  await expect(options.getByLabel(/zbliża się stała płatność/)).toBeChecked();
});

test('a switched off pillar gives no reminders', async ({ page }) => {
  await signUp(page);
  await ikeAccount(page);
  await page.request.post('/api/bills', {
    data: { name: 'Prąd', amount: 120.5, cycle: 'monthly', anchor: '2026-12-23', accountId: null },
  });
  await page.request.post('/api/reminders', { data: { title: 'Własne', day: DAY } });
  const kinds = async () => (await due(page, '2026-12-21')).map((r) => r.kind).sort();
  expect(await kinds()).toEqual(['ike', 'own', 'payment']);

  await page.request.patch('/api/layout/features', { data: { investing: false } });
  expect(await kinds()).toEqual(['own', 'payment']);
  await page.request.patch('/api/layout/features', { data: { investing: true, loans: false } });
  expect(await kinds()).toEqual(['ike', 'own']);

  await at(page, '2026-12-21');
  await page.goto('/dashboard');
  const list = page.getByTestId('reminders');
  await expect(list).toContainText('wpłaty na IKE');
  await expect(list).not.toContainText('Prąd');
  await expect(page.getByTestId('menu-reminders').first()).toBeVisible();
});

test('a tax date goes to the calendar of the device as a file', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await at(page);
  await page.goto('/limits');
  const term = page.getByTestId('term').filter({ hasText: 'Ostatni dzień wpłat na IKE i IKZE' });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    term.getByRole('button', { name: /^Dodaj do kalendarza/ }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('term-2026-12-31.ics');
  const text = readFileSync(await file.path(), 'utf8');
  expect(text).toContain('DTSTART;VALUE=DATE:20261231');
  expect(text).toContain('UID:term-2026-12-31@bilans');
});

test('the help finds questions without Polish letters and says when nothing matches', async ({ page }) => {
  await signUp(page);
  await page.goto('/settings');
  const help = page.locator('#pomoc');
  const search = help.getByLabel('Szukaj w pomocy');
  await search.fill('haslo pdf');
  await expect(help.getByTestId('help').locator('details')).toHaveCount(1);
  await help.getByText('Gdzie wpisać hasło do PDF z potwierdzeniem?').click();
  await expect(help.getByText('Sejf haseł do PDF', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/question=haslo/);

  await search.fill('kryptowaluty');
  await expect(help.getByRole('status')).toContainText('Brak wyników dla „kryptowaluty”');
});

test('the bell in the menu says what waits, leads to it and is read after that', async ({ page }) => {
  await signUp(page);
  await at(page, '2026-12-21');
  await ikeAccount(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await page.goto('/envelopes');
  const bell = page.getByTestId('menu-reminders').first();
  await expect(bell).toHaveText('1');
  await expect(bell).toHaveAttribute('title', /wpłaty na IKE/);
  // It stands on the entry it is about, not on the heading of the pillar.
  const entry = page.getByRole('navigation').getByRole('link', { name: 'Limity i terminy' });
  const [at1, at2] = [(await bell.boundingBox())!, (await entry.boundingBox())!];
  expect(at1.y).toBeGreaterThanOrEqual(at2.y);
  expect(at1.y + at1.height).toBeLessThanOrEqual(at2.y + at2.height);
  await bell.click();
  await expect(page).toHaveURL(/\/limits$/);
  await expect(page.getByTestId('menu-reminders')).toHaveCount(0);
  await page.goto('/dashboard');
  await expect(page.getByTestId('reminders')).toContainText('wpłaty na IKE');
  await expect(page.getByTestId('menu-reminders')).toHaveCount(0);
});

test('the name at the bottom of the menu opens the settings of the account', async ({ page }) => {
  await signUp(page);
  await page.goto('/dashboard');
  const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
  await nav.getByRole('link', { name: /Ustawienia konta/ }).click();
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(page.getByRole('heading', { name: 'Twoje konto', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Hasło' })).toBeVisible();
});

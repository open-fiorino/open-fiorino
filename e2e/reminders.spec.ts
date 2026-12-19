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
  await page.goto('/ustawienia');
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

  await page.goto('/pulpit');
  const list = page.getByTestId('reminders');
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list).toContainText('Zapłacić za przedszkole');
  await expect(list).not.toContainText('Kupić choinkę');
  const count = page.getByTestId(isMobile ? 'bar-reminders' : 'menu-reminders');
  await expect(count).toContainText('2 przypomnienia');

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
    'Do 31 grudnia wpłaty na IKE i IKZE za 2026',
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
  await page.goto('/ustawienia');
  const saving = page.getByRole('group', { name: 'Oszczędzanie: przypominaj, gdy' });
  const loans = page.getByRole('group', { name: 'Kredyty: przypominaj, gdy' });
  await expect(saving.getByRole('checkbox')).toHaveCount(3);
  await loans.getByLabel(/zbliża się rata kredytu/).uncheck();
  await expect(page.getByText('Nie przypomnimy, gdy zbliża się rata kredytu.')).toBeVisible();
  await page.reload();
  await expect(loans.getByLabel(/zbliża się rata kredytu/)).not.toBeChecked();
  await expect(saving.getByLabel(/zbliża się stała płatność/)).toBeChecked();

  await page
    .getByTestId('feature-loans')
    .getByRole('checkbox', { name: /^Kredyty/ })
    .uncheck();
  await expect(loans).toBeHidden();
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
  await page.request.patch('/api/layout/features', { data: { investing: true, saving: false } });
  expect(await kinds()).toEqual(['ike', 'own']);

  await at(page, '2026-12-21');
  await page.goto('/pulpit');
  const list = page.getByTestId('reminders');
  await expect(list).toContainText('wpłaty na IKE i IKZE');
  await expect(list).not.toContainText('Prąd');
  await expect(page.getByTestId('menu-reminders').first()).toBeVisible();
});

test('a tax date offers a reminder a few days ahead and takes it back', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await at(page);
  await page.goto('/podatki');
  const term = page.getByTestId('term').filter({ hasText: 'Ostatni dzień wpłat na IKE i IKZE' });
  await term.getByRole('button', { name: /Przypomnij 28 gru/ }).click();
  await expect(term.getByTestId('term-reminder')).toContainText('Przypomnimy 28 gru 2026');
  expect((await due(page, '2026-12-28')).map((r) => r.text)).toEqual([
    'Ostatni dzień wpłat na IKE i IKZE za 2026: 31 gru 2026',
  ]);

  await term.getByRole('button', { name: /Cofnij/ }).click();
  await expect(term.getByRole('button', { name: /Przypomnij 28 gru/ })).toBeVisible();
  expect(await due(page, '2026-12-28')).toEqual([]);
});

test('the help finds questions without Polish letters and says when nothing matches', async ({ page }) => {
  await signUp(page);
  await page.goto('/ustawienia');
  const help = page.locator('#pomoc');
  const search = help.getByLabel('Szukaj w pomocy');
  await search.fill('haslo pdf');
  await expect(help.getByTestId('help').locator('details')).toHaveCount(1);
  await help.getByText('Gdzie wpisać hasło do PDF z potwierdzeniem?').click();
  await expect(help.getByText('Sejf haseł do PDF', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/pytanie=haslo/);

  await search.fill('kryptowaluty');
  await expect(help.getByRole('status')).toContainText('Brak wyników dla „kryptowaluty”');
});

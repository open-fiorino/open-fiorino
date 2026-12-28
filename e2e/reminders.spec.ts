import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { headerAction, signUp } from './helpers';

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
  const list = page.getByTestId('todo');
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list).toContainText('Zapłacić za przedszkole');
  await expect(list).not.toContainText('Kupić choinkę');
  const count = page.getByTestId(isMobile ? 'bar-reminders' : 'menu-reminders');
  await expect(count).toContainText('2');

  await list.getByRole('button', { name: 'Więcej: Zapłacić za przedszkole' }).click();
  await list.getByRole('button', { name: 'Odłóż na jutro: Zapłacić za przedszkole' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  // The same from the keyboard.
  await list.getByRole('button', { name: 'Więcej: Oddać książki do biblioteki' }).focus();
  await page.keyboard.press('Enter');
  await expect(list.getByRole('button', { name: /^Zamknij: Oddać/ })).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(list.getByRole('button', { name: 'Zamknij: Oddać książki do biblioteki' })).toBeFocused();
  await page.keyboard.press('Enter');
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

/** Screens with a settings button and the reminders behind it. */
const SCREENS: { path: string; kinds: Record<string, RegExp> }[] = [
  { path: '/loans', kinds: { loan: /zbliża się rata kredytu/, rate: /kończy się okres stałego/ } },
  { path: '/investments/accounts', kinds: { ike: /kończy się czas na wpłaty/ } },
  { path: '/tax', kinds: { pit: /zeznania rocznego/ } },
];
/** Saving has them on its own settings screen. */
const SAVING: Record<string, RegExp> = {
  envelope: /w kopercie wydane za dużo/,
  payment: /zbliża się stała płatność/,
  statement: /wyciąg z konta jest stary/,
};
const SAVING_SCREENS = [
  '/budget',
  '/budget/spending',
  '/envelopes',
  '/transactions',
  '/transactions/accounts',
  '/bills',
  '/bills/regular',
  '/savings/jars',
  '/savings/50-30-20',
  '/savings',
];

test('each screen has its own reminders behind one button, Saving on its settings, also for a person who only looks @phone', async ({
  page,
  browser,
}) => {
  // It walks every screen as two people; under a full run it takes close to the default 30 s.
  test.slow();
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await page.request.put('/api/savings', { data: { jars: true } });
  const invite = await (
    await page.request.post('/api/household/invites', {
      data: { email: `${randomUUID()}@example.com`, role: 'viewer' },
    })
  ).json();
  const viewer = await browser.newContext({ viewport: page.viewportSize() });
  const guest = await viewer.newPage();
  await guest.request.post('/api/auth/join', {
    data: { token: invite.token, name: 'Ewa', password: 'correct-horse' },
  });
  await guest.request.patch('/api/layout/features', { data: { tax: true } });

  for (const p of [page, guest]) {
    const seen: string[] = [];
    const off = async () =>
      (await (await p.request.get(`/api/reminders?day=${DAY}`)).json()).off.sort() as string[];
    for (const { path, kinds } of SCREENS) {
      await p.goto(path);
      await p.goto(path);
      const button = await headerAction(p, 'Ustawienia');
      await button.focus();
      await p.keyboard.press('Enter');
      const dialog = p.getByRole('dialog', { name: /^Ustawienia: / });
      await expect(dialog.getByRole('checkbox')).toHaveCount(Object.keys(kinds).length);
      for (const [kind, label] of Object.entries(kinds)) {
        await dialog.getByLabel(label).focus();
        await p.keyboard.press('Space');
        await expect(dialog.locator('ui-notice').getByText(/^Nie przypomnimy, gdy /)).toContainText(label);
        seen.push(kind);
        expect(await off()).toEqual([...seen].sort());
      }
      await expect(dialog.getByRole('textbox')).toHaveCount(0);
      await p.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(p.locator('app-header .acts :focus')).toHaveCount(1);
    }

    for (const path of SAVING_SCREENS) {
      await p.goto(path);
      await p.waitForLoadState('networkidle');
      const gear = p
        .locator('app-header .acts')
        .locator('[appMain], [appMore]')
        .filter({ hasText: 'Ustawienia' });
      await expect(gear, path).toHaveCount(0);
    }
    const card = p.getByTestId('saving-reminders');
    await expect(card.getByRole('checkbox')).toHaveCount(3);
    for (const [kind, label] of Object.entries(SAVING)) {
      await card.getByLabel(label).click();
      await expect(card.locator('ui-notice').getByText(/^Nie przypomnimy, gdy /)).toContainText(label);
      seen.push(kind);
      expect(await off()).toEqual([...seen].sort());
    }
    expect(seen).toHaveLength(7);
    // The choice stays after a reload.
    await p.reload();
    await expect(card.locator('input:checked')).toHaveCount(0);
    await card.getByLabel(SAVING.payment!).click();
    await expect(card.locator('input:checked')).toHaveCount(1);
  }
  await viewer.close();
});

test('add-ons of the pillars are switched in the main settings', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { investing: true, loans: true } });
  // Outside the pillars the menu keeps the last one open.
  await page.goto('/investments');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto('/settings');
  const menu = page.getByRole('navigation', { name: 'Główna nawigacja' });
  await page.getByTestId('feature-tax').getByRole('checkbox').check();
  await expect(menu.getByRole('link', { name: 'Podatki' })).toBeVisible();
  await page.goto('/loans');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.goto('/settings');
  await page.getByTestId('feature-business').getByRole('checkbox').check();
  await expect(menu.getByRole('link', { name: 'Firmy' })).toBeVisible();
  await page.getByTestId('feature-loans').getByRole('checkbox').uncheck();
  await expect(page.getByTestId('feature-business')).toHaveCount(0);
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
  expect(await kinds()).toEqual(['ike', 'own', 'payment']);
  await page.request.patch('/api/layout/features', { data: { loans: true, saving: false } });
  expect(await kinds()).toEqual(['ike', 'own']);

  await at(page, '2026-12-21');
  await page.goto('/dashboard');
  const list = page.getByTestId('todo');
  await expect(list).toContainText('wpłaty na IKE');
  await expect(list).not.toContainText('Prąd');
  await expect(page.getByTestId('menu-reminders').first()).toBeVisible();
});

test('a tax date goes to the calendar of the device as a file', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await at(page);
  await page.goto('/investments/accounts');
  const term = page.getByTestId('term').filter({ hasText: 'Ostatni dzień wpłat na IKE i IKZE' });
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    term.getByRole('button', { name: /^Dodaj do kalendarza/ }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('term-2026-12-31.ics');
  const text = readFileSync(await file.path(), 'utf8');
  expect(text).toContain('DTSTART;VALUE=DATE:20261231');
  expect(text).toContain('UID:term-2026-12-31@openfiorino');
});

test('the help finds questions without Polish letters and says when nothing matches', async ({ page }) => {
  await signUp(page);
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Pomoc' }).click();
  await expect(page).toHaveURL(/\/help$/);
  const help = page.locator('app-help-page');
  const search = help.getByLabel('Szukaj w pomocy');
  await search.fill('haslo pdf');
  await expect(help.getByTestId('help').locator('details')).toHaveCount(1);
  await help.getByText('Gdzie wpisać hasło do PDF z potwierdzeniem?').click();
  await expect(help.getByText('Sejf haseł do PDF', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/question=haslo/);

  await search.fill('kryptowaluty');
  await expect(help.getByRole('status')).toContainText('Brak wyników dla „kryptowaluty”');
});

test('reminders are counted at a folded pillar, at the entry once unfolded and on the icon, and read once opened', async ({
  page,
}) => {
  await signUp(page);
  await at(page, '2026-12-21');
  await ikeAccount(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/envelopes');
  const menu = page.getByRole('navigation', { name: 'Główna nawigacja' });
  const count = page.getByTestId('menu-reminders');
  const pillar = menu.locator('.head').filter({ hasText: 'Inwestowanie' });
  await expect(count).toHaveCount(1);
  await expect(pillar.getByTestId('menu-reminders')).toContainText('1 przypomnienie');
  await pillar.click();
  await expect(page).toHaveURL(/\/investments$/);
  const entry = menu.getByRole('link', { name: /^Konta i limity/ });
  await expect(entry.getByTestId('menu-reminders')).toContainText('1');
  await expect(pillar.getByTestId('menu-reminders')).toHaveCount(0);
  // With icons only it stands on the icon.
  await page.locator('app-shell .size').click();
  const [badge, icon] = [
    (await entry.getByTestId('menu-reminders').boundingBox())!,
    (await entry.locator('ui-icon').boundingBox())!,
  ];
  expect(badge.x).toBeLessThan(icon.x + icon.width + 4);
  expect(badge.y).toBeLessThan(icon.y + icon.height / 2);
  // The reload below would cut off the note that it was read.
  await Promise.all([page.waitForResponse((r) => r.url().endsWith('/api/reminders/seen')), entry.click()]);
  await expect(page).toHaveURL(/\/investments\/accounts$/);
  await expect(count).toHaveCount(0);
  await page.goto('/dashboard');
  await expect(page.getByTestId('todo')).toContainText('wpłaty na IKE');
  await expect(count).toHaveCount(0);
});

test('the name in the corner opens the settings of the account', async ({ page }) => {
  await signUp(page);
  await page.goto('/dashboard');
  await page.getByRole('button', { name: /konto i ustawienia$/ }).click();
  await page.getByRole('link', { name: 'Twoje konto' }).click();
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(page.getByRole('heading', { name: 'Twoje konto', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hasło' })).toBeVisible();
});

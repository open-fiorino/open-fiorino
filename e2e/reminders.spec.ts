import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { signUp } from './helpers';
import { onDay } from './on-day';

const DAY = '2026-12-20';

/** The story is told on 2026-12-20. */
const test = onDay(DAY);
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

test('a reminder shows on its day and "Zrobione" ends it @phone', async ({ page, isMobile }) => {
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

  await list.getByRole('button', { name: 'Zrobione: Zapłacić za przedszkole' }).click();
  await expect(list.getByRole('listitem')).toHaveCount(1);
  // The same from the keyboard.
  await list.getByRole('button', { name: 'Zrobione: Oddać książki do biblioteki' }).focus();
  await page.keyboard.press('Enter');
  await expect(list.getByRole('listitem')).toHaveCount(0);
  await expect(list).toContainText('Wszystko zrobione');
  await expect(count).toBeHidden();

  // Ended ones leave the settings too; tomorrow only the one for that day comes.
  expect((await due(page, '2026-12-21')).map((r) => r.text)).toEqual(['Kupić choinkę']);
  await page.goto('/settings');
  await expect(card.getByTestId('own-reminders')).not.toContainText('Zapłacić za przedszkole');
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

/** Each pillar has its reminders on its own settings screen, in a card "Przypominaj, gdy". */
const PILLARS: { path: string; card: string; kinds: Record<string, RegExp> }[] = [
  {
    path: '/investments/settings',
    card: 'investing-reminders',
    kinds: { ike: /kończy się czas na wpłaty/, pit: /zeznania rocznego/, price: /kurs spółki lub funduszu/ },
  },
  {
    path: '/loans/settings',
    card: 'debt-reminders',
    kinds: { loan: /zbliża się rata kredytu/, rate: /kończy się okres stałego/ },
  },
  {
    path: '/savings',
    card: 'saving-reminders',
    kinds: {
      envelope: /w kopercie wydane za dużo/,
      payment: /zbliża się stała płatność/,
      statement: /wyciąg z konta jest stary/,
      deposit: /kończy się lokata/,
      bank: /bank przestaje wysyłać transakcje/,
    },
  },
];
/** Screens that had a settings button in their heading before. */
const NO_GEAR = [
  '/budget',
  '/budget/spending',
  '/envelopes',
  '/accounts',
  '/transactions',
  '/bills',
  '/bills/regular',
  '/savings/jars',
  '/savings/50-30-20',
  '/investments',
  '/investments/accounts',
  '/tax',
  '/loans',
];

test('reminders are switched on the settings of their pillar, also by a person who only looks @phone', async ({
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
    for (const { path, card: id, kinds } of PILLARS) {
      await p.goto(path);
      const card = p.getByTestId(id);
      await expect(card.getByRole('checkbox')).toHaveCount(Object.keys(kinds).length);
      for (const [kind, label] of Object.entries(kinds)) {
        await card.getByLabel(label).click();
        await expect(card.locator('ui-notice').getByText(/^Nie przypomnimy, gdy /)).toContainText(label);
        seen.push(kind);
        expect(await off()).toEqual([...seen].sort());
      }
    }
    expect(seen).toHaveLength(10);
    // The choice stays after a reload.
    await p.reload();
    const card = p.getByTestId('saving-reminders');
    await expect(card.locator('input:checked')).toHaveCount(0);
    await card.getByLabel(/zbliża się stała płatność/).click();
    await expect(card.locator('input:checked')).toHaveCount(1);

    for (const path of NO_GEAR) {
      await p.goto(path);
      await p.waitForLoadState('networkidle');
      const gear = p
        .locator('app-header .acts')
        .locator('[appMain], [appMore]')
        .filter({ hasText: 'Ustawienia' });
      await expect(gear, path).toHaveCount(0);
    }
  }
  await viewer.close();
});

test('add-ons of a pillar are switched on its settings, the main settings have none of them', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { investing: true, loans: true } });
  const menu = page.getByRole('navigation', { name: 'Główna nawigacja' });
  await page.goto('/investments/settings');
  const taxes = page.getByTestId('tax-settings');
  await expect(taxes.getByRole('button', { name: /^Podatek i firma/ })).toHaveCount(0);
  await taxes.getByRole('checkbox', { name: /^Pokazuj podatki/ }).check();
  await expect(menu.getByRole('link', { name: 'Podatki' })).toBeVisible();
  await expect(taxes.getByRole('button', { name: /^Podatek i firma/ })).toBeVisible();

  await page.goto('/loans/settings');
  await page
    .getByTestId('debt-addons')
    .getByRole('checkbox', { name: /^Firmy/ })
    .check();
  await expect(menu.getByRole('link', { name: 'Firmy' })).toBeVisible();

  await page.goto('/settings');
  await expect(page.getByTestId('feature-reports')).toBeVisible();
  await expect(page.getByTestId('feature-tax')).toHaveCount(0);
  await expect(page.getByTestId('feature-business')).toHaveCount(0);

  await page.goto('/loans/settings');
  await page
    .getByTestId('debt-addons')
    .getByRole('checkbox', { name: /^Firmy/ })
    .uncheck();
  await expect(page.getByTestId('debt-addons')).toContainText('Firmy: wyłączone.');
  await expect(menu.getByRole('link', { name: 'Firmy' })).toHaveCount(0);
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
  await expect(list).toContainText('Ostatnie dni na IKE');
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

const menu = (page: Page) => page.getByRole('navigation', { name: 'Główna nawigacja' });
const window_ = (page: Page) => page.getByRole('dialog', { name: 'Przypomnienia' });
const bill = (page: Page, name: string, anchor: string) =>
  page.request.post('/api/bills', {
    data: { name, amount: 120.5, cycle: 'monthly', anchor, accountId: null },
  });

test('opening the screen leaves the number; "Zapłacone" lowers it in the menu, the window and the dashboard, and "Cofnij" raises it', async ({
  page,
}) => {
  await signUp(page);
  await page.request.post('/api/badges/seen');
  await at(page, '2026-12-21');
  await bill(page, 'Prąd', '2026-12-22');
  await bill(page, 'Woda', '2026-12-23');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/budget');
  const count = menu(page).getByTestId('menu-reminders');
  await expect(count).toHaveCount(1);
  await expect(count).toHaveAccessibleName('Pokaż 2 przypomnienia');
  await menu(page).getByRole('link', { name: 'Płatności', exact: true }).click();
  await expect(page).toHaveURL(/\/bills$/);
  await page.goto('/dashboard');
  await expect(count).toHaveText('2');

  const todo = page.getByTestId('todo');
  await expect(todo.getByRole('listitem')).toHaveCount(2);
  await count.click();
  const rows = window_(page).getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Prąd');
  // The same icon of one size as on the dashboard.
  for (const row of [rows.first(), todo.getByRole('listitem').first()]) {
    await expect(row).toHaveAttribute('data-pillar', 'saving');
    await expect(row.locator('app-todo-mark')).toHaveAttribute('data-icon', 'payments');
    expect((await row.locator('app-todo-mark svg').boundingBox())!.width).toBe(28);
  }
  await expect(rows.first().locator('a, button')).toHaveCount(1);
  await window_(page).getByRole('button', { name: 'Zapłacone: Prąd' }).click();
  await expect(rows).toHaveCount(1);
  await expect(window_(page).getByRole('button', { name: 'Cofnij: Prąd' })).toBeFocused();
  await expect(count).toHaveText('1');
  await expect(todo.getByRole('listitem')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(rows).toHaveCount(2);
  await expect(count).toHaveText('2');
  await expect(todo.getByRole('listitem')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(window_(page)).toBeHidden();
  await expect(count).toBeFocused();

  // Done on the dashboard, it leaves the window too.
  await todo.getByRole('button', { name: 'Zapłacone: Woda' }).click();
  await expect(count).toHaveText('1');
  await count.click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('Prąd');
  await page.keyboard.press('Escape');

  // Done on another device, it goes once the app asks again.
  await page.request.post('/api/reminders/close', { data: { key: (await due(page, '2026-12-21'))[0]!.key } });
  await page.goto('/budget');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(count).toHaveCount(0);
});

test('with the last one done in the window the number is gone and the window says all is done', async ({
  page,
}) => {
  await signUp(page);
  await at(page, '2026-12-21');
  await bill(page, 'Prąd', '2026-12-22');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/budget');
  const count = menu(page).getByTestId('menu-reminders');
  await count.click();
  await window_(page).getByRole('button', { name: 'Zapłacone: Prąd' }).click();
  await expect(window_(page)).toContainText('Wszystko zrobione');
  await expect(window_(page).getByRole('listitem')).toHaveCount(0);
  await expect(count).toHaveCount(0);
  await page.keyboard.press('Escape');
  // The number is gone, so the focus goes to the entry it stood by.
  await expect(menu(page).getByRole('link', { name: 'Płatności', exact: true })).toBeFocused();
});

test('the number works folded, unfolded and with icons only, by the keyboard too, and does not unfold the pillar', async ({
  page,
}) => {
  await signUp(page);
  await at(page, '2026-12-21');
  await ikeAccount(page);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/envelopes');
  const count = menu(page).getByTestId('menu-reminders');
  const pillar = menu(page).locator('.head').filter({ hasText: 'Inwestowanie' });
  await expect(count).toHaveCount(1);
  await expect(count).toHaveAccessibleName('Pokaż 1 przypomnienie');
  await count.focus();
  await page.keyboard.press('Enter');
  await expect(window_(page).getByRole('listitem')).toContainText('Ostatnie dni na IKE');
  await expect(window_(page).getByRole('link', { name: /^Więcej: / })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(count).toBeFocused();
  await expect(page).toHaveURL(/\/envelopes$/);
  await expect(pillar).toHaveAttribute('aria-expanded', 'false');

  await pillar.click();
  await expect(page).toHaveURL(/\/investments$/);
  const entry = menu(page)
    .locator('.line')
    .filter({ has: page.getByRole('link', { name: 'Konta i limity' }) });
  await expect(entry.getByTestId('menu-reminders')).toHaveText('1');
  await expect(pillar.locator('..').getByTestId('menu-reminders')).toHaveCount(0);
  await entry.getByTestId('menu-reminders').click();
  await expect(window_(page).getByRole('listitem')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/investments$/);

  // With icons only it stands on the icon.
  await page.locator('app-shell .size').click();
  const [badge, icon] = [
    (await entry.locator('em').boundingBox())!,
    (await entry.locator('ui-icon').boundingBox())!,
  ];
  expect(badge.x).toBeLessThan(icon.x + icon.width + 4);
  expect(badge.y).toBeLessThan(icon.y + icon.height / 2);
  await entry.getByTestId('menu-reminders').click();
  await expect(window_(page).getByRole('listitem')).toContainText('Ostatnie dni na IKE');
  await window_(page)
    .getByRole('link', { name: /^Więcej: / })
    .click();
  await expect(window_(page)).toBeHidden();
  await expect(page).toHaveURL(/\/investments\/accounts/);
});

test.describe('with a finger', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1280, height: 800 } });
  test('the number is 44 px high in every state of the menu', async ({ page }) => {
    await signUp(page);
    await at(page, '2026-12-21');
    await ikeAccount(page);
    await bill(page, 'Prąd', '2026-12-22');
    await page.goto('/budget');
    const count = menu(page).getByTestId('menu-reminders');
    await expect(count).toHaveCount(2);
    for (const state of ['full', 'icons']) {
      for (const box of await count.evaluateAll((all) => all.map((e) => e.getBoundingClientRect().height)))
        expect(box, state).toBeGreaterThanOrEqual(44);
      await page.locator('app-shell .size').click();
    }
  });
});

test('the number in the menu of a phone opens the window with the reminders of that pillar @phone', async ({
  page,
}) => {
  await signUp(page);
  await at(page, '2026-12-21');
  await ikeAccount(page);
  await bill(page, 'Prąd', '2026-12-22');
  await bill(page, 'Woda', '2026-12-23');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/budget');
  const bar = page.getByRole('navigation', { name: 'Nawigacja', exact: true });
  await expect(bar.getByRole('link', { name: /^Oszczędzanie/ }).getByTestId('bar-reminders')).toContainText(
    '2',
  );
  await bar.getByRole('link', { name: /^Oszczędzanie/ }).click();
  const bell = page.getByRole('dialog').getByRole('button', { name: 'Pokaż 2 przypomnienia' });
  await bell.click();
  const rows = window_(page).getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Prąd');
  await expect(rows.nth(1)).toContainText('Woda');
  await expect(window_(page)).not.toContainText('IKE');
  await window_(page).getByRole('button', { name: 'Zapłacone: Woda' }).click();
  await expect(rows).toHaveCount(1);
  await expect(bar.getByTestId('bar-reminders').filter({ visible: true }).first()).toBeVisible();
  await expect(bar.getByRole('link', { name: /^Oszczędzanie/ }).getByTestId('bar-reminders')).toContainText(
    '1',
  );
  await window_(page).getByRole('button', { name: 'Zamknij' }).click();
  await expect(bar.getByRole('link', { name: /^Oszczędzanie/ })).toBeFocused();
  await expect(page).toHaveURL(/\/budget$/);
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

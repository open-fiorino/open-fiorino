import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { addDays } from '../apps/api/src/common/dates';
import { mbankFile, signUp, sql, upload, uploadBank, xtbFile } from './helpers';

/** Names in the main menu: the open pillar and the person on a computer, the bar and "More" on a phone. */
async function menu(page: Page): Promise<string[]> {
  const side = page.getByRole('navigation', { name: 'Główna nawigacja' });
  if (await side.isVisible()) {
    const names = await side.locator('.groups a:not(.head)').allInnerTexts();
    await page.getByRole('button', { name: /konto i ustawienia$/ }).click();
    names.push(...(await page.locator('app-person-menu [popover] a').allInnerTexts()));
    await page.keyboard.press('Escape');
    return names.map((t) => t.trim()).filter((t) => t && t !== 'Twoje konto');
  }
  const bar = page.getByRole('navigation', { name: 'Nawigacja' });
  const links = page.getByRole('dialog').locator('a:not([href="/settings/account"])');
  const names = ['Pulpit'];
  // A second tap on the open dashboard lists the screens of every pillar.
  for (const open of [
    bar.getByRole('link', { name: 'Pulpit' }),
    bar.getByRole('button', { name: 'Więcej' }),
  ]) {
    await open.click();
    await expect(links.first()).toBeVisible();
    names.push(...(await links.allInnerTexts()));
    await page.keyboard.press('Escape');
  }
  return names.map((t) => t.trim()).filter(Boolean);
}

const order = (page: Page) =>
  page.locator('.cards ui-card').evaluateAll((cards) => cards.map((c) => c.getAttribute('data-testid')));

test('a new person who picks only investing sees just its screens @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/start');
  await page.getByRole('button', { name: /Inwestowanie/ }).click();
  await expect(page.getByRole('button', { name: /Inwestowanie/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Dalej' }).click();
  await expect(page.getByRole('heading', { name: 'Skąd masz plik?' })).toBeVisible();
  await page.getByRole('link', { name: 'Pomiń' }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Inwestycje u maklera' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Wydatki z banku' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Kredyt', exact: true })).toHaveCount(0);
  // The crest is in the menu of the person; on a phone that is the sheet of "More".
  const phone = page.viewportSize()!.width < 500;
  expect((await menu(page)).sort()).toEqual(
    [
      'Domownicy',
      phone ? 'Mój herb' : 'Odznaki',
      'Import',
      'Pulpit',
      'Ustawienia aplikacji',
      'Przegląd',
      'Ustawienia',
      'Aktywa',
      'Operacje',
      'Wyniki',
      'Dochód pasywny',
      'Koszty',
      'Konta i limity',
    ].sort(),
  );
});

test('data of a switched off pillar proposes switching it on', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', {
    data: { saving: false, investing: true, loans: false },
  });
  await page.goto('/dashboard');
  await expect(page.getByTestId('feature-proposal')).toHaveCount(0);

  await uploadBank(page.request, mbankFile([['2026-12-01', 'BIEDRONKA', '', -50]]));
  await page.goto('/import');
  const proposal = page.getByTestId('feature-proposal');
  await expect(proposal).toContainText('„Oszczędzanie”');
  await proposal.getByRole('button', { name: 'Włącz Oszczędzanie' }).click();
  await expect(proposal).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Główna nawigacja' }).getByRole('link', { name: 'Transakcje' }),
  ).toBeVisible();
});

test('"not now" waits for more data, and a switched off screen still opens by its address', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { saving: true, loans: false } });
  const loan = {
    name: 'Hipoteka',
    bank: 'Bank',
    amount: 100000,
    firstDue: '2025-01-15',
    months: 120,
    rate: 7,
    kind: 'equal',
  };
  await page.request.post('/api/loans', { data: loan });
  await page.goto('/dashboard');
  await page.getByTestId('feature-proposal').getByRole('button', { name: 'Nie teraz' }).click();
  await expect(page.getByTestId('feature-proposal')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('loans')).toHaveCount(0);
  await expect(page.getByTestId('feature-proposal')).toHaveCount(0);
  await page.request.post('/api/loans', { data: { ...loan, name: 'Auto' } });
  await page.goto('/transactions');
  await expect(page.getByTestId('feature-proposal')).toContainText('„Zobowiązania”');

  await page.goto('/reports');
  const off = page.getByTestId('feature-off');
  await expect(off).toContainText('Dodatek „Raporty” jest wyłączony');
  await expect(page.getByRole('heading', { name: 'Raporty', level: 1 })).toBeVisible();
  await off.getByRole('button', { name: 'Włącz Raporty' }).click();
  await expect(off).toHaveCount(0);
  await expect(
    page.getByRole('navigation', { name: 'Główna nawigacja' }).getByRole('link', { name: 'Raporty' }),
  ).toBeVisible();
});

test('an account from before pillars keeps on what it has data for', async ({ page }) => {
  await signUp(page);
  const me = await (await page.request.get('/api/auth/me')).json();
  await sql('INSERT INTO user_layout (user_id, from_data) VALUES ($1, true)', [me.id]);
  await upload(
    page.request,
    xtbFile([['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']]),
  );
  await page.goto('/dashboard');
  await expect(page.getByTestId('portfolio')).toBeVisible();
  const names = await menu(page);
  const phone = names.includes('Inwestycje');
  expect(names.sort()).toEqual(
    [
      'Domownicy',
      phone ? 'Mój herb' : 'Odznaki',
      'Import',
      'Pulpit',
      'Ustawienia aplikacji',
      // The bar of a phone names the section; a computer has its first screen under the pillar.
      phone ? 'Inwestycje' : 'Przegląd',
      'Aktywa',
      'Operacje',
      'Wyniki',
      'Dochód pasywny',
      'Koszty',
      'Konta i limity',
      'Ustawienia',
    ].sort(),
  );
});

test('settings switch pillars and add-ons and keep one pillar on', async ({ page }) => {
  await signUp(page);
  await page.goto('/settings');
  const card = page.locator('#filary');
  await card.getByRole('checkbox', { name: /^Zobowiązania/ }).uncheck();
  await expect(card.getByText('Zobowiązania: wyłączone. Dane zostają, wrócą po włączeniu.')).toBeVisible();
  await card.getByRole('checkbox', { name: /Oszczędzanie/ }).uncheck();
  await expect(card.getByRole('checkbox', { name: /Inwestowanie/ })).toBeDisabled();
  await card.getByRole('checkbox', { name: /^Raporty/ }).check();
  const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
  await expect(nav.getByRole('link', { name: 'Raporty' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Kredyty' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: 'Transakcje' })).toHaveCount(0);
});

test('old settings of the pillars lead to the screens that hold them now, and the menu has no gears @phone', async ({
  page,
}) => {
  await signUp(page);
  for (const [old, now] of [
    ['/settings/savings?method=503020', '/savings?method=503020'],
    ['/settings/investing', '/investments/settings'],
    ['/settings/debts', '/loans/settings'],
    ['/ustawienia/inwestowanie', '/investments/settings'],
    ['/ustawienia/zobowiazania', '/loans/settings'],
  ]) {
    await page.goto(old!);
    await expect(page).toHaveURL((u) => u.pathname + u.search === now);
  }
  const settings = page.locator('app-shell a[href^="/settings"]').filter({ visible: true });
  await expect
    .poll(async () =>
      [...new Set(await settings.evaluateAll((all) => all.map((a) => a.getAttribute('href'))))].sort(),
    )
    .toEqual([]);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Ustawienia aplikacji', level: 1 })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: /^Ustawienia/ })).toHaveCount(0);
});

test('the menu shows the saving method in use, at once after a change', async ({ page }) => {
  await signUp(page);
  await page.goto('/savings?method=503020');
  const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
  await expect(nav.getByRole('link', { name: 'Koperty' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Skarbonki' })).toHaveCount(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Tak, włącz 50/30/20' }).click();
  await expect(nav.getByRole('link', { name: '50/30/20' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Koperty' })).toHaveCount(0);

  // Its own address still opens the method switched off and offers to switch it on.
  await page.goto('/envelopes');
  await expect(page.getByText(/^Budżet prowadzi teraz 50\/30\/20/)).toBeVisible();
  await page.getByRole('button', { name: 'Włącz koperty' }).click();
  await expect(nav.getByRole('link', { name: 'Koperty' })).toBeVisible();
  await expect(nav.getByRole('link', { name: '50/30/20' })).toHaveCount(0);
  await expect(page.getByText(/^Budżet prowadzi teraz/)).toHaveCount(0);

  await page.goto('/savings?method=jars');
  await page.getByRole('button', { name: 'Włącz dodatek' }).click();
  await expect(nav.getByRole('link', { name: 'Skarbonki' })).toBeVisible();
});

test('payments work with debts off, without installments, and offer saving when it is off', async ({
  page,
}) => {
  await signUp(page);
  await page.request.post('/api/loans', {
    data: { name: 'Auto', amount: 40000, firstDue: '2025-01-05', months: 60, rate: 9, kind: 'equal' },
  });
  const today = new Date().toISOString().slice(0, 10);
  await uploadBank(page.request, mbankFile([[`${today.slice(0, 7)}-01`, 'BIEDRONKA', '', -50]]));
  const soon = addDays(today, 5);
  await page.request.post('/api/bills', {
    data: { name: 'Prąd', amount: 120.5, cycle: 'monthly', anchor: soon, accountId: null },
  });
  const kinds = async () =>
    (await (await page.request.get('/api/bills')).json()).events.map((e: { kind: string }) => e.kind).sort();
  expect(await kinds()).toEqual(['loan', 'payment']);
  await page.request.patch('/api/layout/features', { data: { loans: false } });
  expect(await kinds()).toEqual(['payment']);
  await page.goto('/bills');
  const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
  await expect(nav.locator('[aria-current=page]')).toHaveText('Najbliższe 30 dni');
  await expect(page.locator('app-event-list').first()).toContainText('Prąd');
  await expect(page.getByTestId('feature-off')).toHaveCount(0);
  await page.goto('/budget');
  await expect(page.getByRole('heading', { name: 'Najbliższe płatności' })).toBeVisible();

  await page.request.patch('/api/layout/features', { data: { loans: true, saving: false } });
  await page.goto('/bills');
  await expect(
    page.getByTestId('feature-off').getByRole('button', { name: 'Włącz Oszczędzanie' }),
  ).toBeVisible();
});

test('a switched off pillar takes its screens and add-ons out of the menu', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { business: true } });
  await page.goto('/loans');
  const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
  await expect(nav.getByRole('link', { name: 'Firmy' })).toBeVisible();
  await page.request.patch('/api/layout/features', { data: { loans: false } });
  await page.reload();
  await expect(nav.getByRole('link', { name: 'Transakcje' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Płatności' })).toBeVisible();
  for (const name of ['Kredyty', 'Firmy'])
    await expect(nav.getByRole('link', { name, exact: true })).toHaveCount(0);

  await page.request.post('/api/loans', {
    data: { name: 'Auto', amount: 40000, firstDue: '2025-01-05', months: 60, rate: 9, kind: 'equal' },
  });
  await page.goto('/dashboard');
  await expect(page.getByTestId('feature-proposal')).toContainText('„Zobowiązania”');
});

test('the dashboard layout follows the person to another device', async ({ page, browser }) => {
  const email = `${randomUUID()}@example.com`;
  await page.request.post('/api/auth/register', { data: { email, password: 'correct-horse', name: 'Ola' } });
  await uploadBank(page.request, mbankFile([['2026-12-01', 'BIEDRONKA', '', -50]]));
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Dostosuj' }).click();
  const arrange = page.getByTestId('arrange');
  await arrange.getByRole('checkbox', { name: 'Do zrobienia' }).uncheck();
  await arrange.getByRole('checkbox', { name: 'Ostatnie transakcje' }).check();
  await arrange.getByRole('button', { name: 'Przesuń wyżej: Ostatnie transakcje' }).click();
  await arrange.getByRole('button', { name: 'Przesuń wyżej: Ostatnie transakcje' }).click();
  await arrange.getByRole('button', { name: 'Przesuń wyżej: Ostatnie transakcje' }).click();
  await arrange.getByRole('button', { name: 'Gotowe' }).click();
  const mine = ['budget', 'recent'];
  await expect.poll(() => order(page)).toEqual(mine);

  const other = await browser.newPage();
  await other.request.post('/api/auth/login', { data: { email, password: 'correct-horse' } });
  await other.goto('/dashboard');
  await expect.poll(() => order(other)).toEqual(mine);
  await other.close();

  await page.getByRole('button', { name: 'Dostosuj' }).click();
  await page.getByRole('button', { name: 'Przywróć układ domyślny' }).click();
  await expect.poll(() => order(page)).toEqual(['budget', 'todo']);
});

test('cards move from the keyboard and each move is read out', async ({ page }) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([['2026-12-01', 'BIEDRONKA', '', -50]]));
  await page.goto('/dashboard?customize=1');
  const arrange = page.getByTestId('arrange');
  const down = arrange.getByRole('button', { name: 'Przesuń niżej: Do wydania' });
  await down.focus();
  await page.keyboard.press('Enter');
  await expect(down).toBeFocused();
  await expect(arrange.locator('[aria-live]')).toHaveText('Do wydania: miejsce 2 z 6.');
  await page.keyboard.press('Space');
  await expect(arrange.locator('[aria-live]')).toHaveText('Do wydania: miejsce 3 z 6.');
  await expect(down).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(arrange.getByRole('button', { name: 'Przesuń wyżej: Do wydania' })).toBeFocused();
  await expect.poll(() => order(page)).toEqual(['todo', 'budget']);
  // Moves are saved one after another; reload only once the server has the last one.
  await expect
    .poll(async () =>
      (await (await page.request.get('/api/layout')).json()).dashboard?.order?.indexOf('budget'),
    )
    .toBe(2);
  await page.reload();
  await expect.poll(() => order(page)).toEqual(['todo', 'budget']);
});

test('the menu marks the open entry or view on every screen, and picks go along', async ({ page }) => {
  await signUp(page);
  await upload(
    page.request,
    xtbFile([['Stock purchase', 'PKN.PL', '2026-02-02T10:00:00', -600, 'OPEN BUY 10 @ 60.00']]),
  );
  await page.goto('/dashboard');
  const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
  // The pillars come with the first answer about what the person uses.
  await expect(nav.locator('.head').filter({ hasText: 'Zobowiązania' })).toBeVisible();
  for (const [url, open, pillar] of [
    ['/budget', 'Miesiąc', 'Oszczędzanie'],
    ['/budget/spending', 'Wydatki', 'Oszczędzanie'],
    ['/accounts', 'Konta', 'Oszczędzanie'],
    ['/bills/regular', 'Stałe płatności', 'Oszczędzanie'],
    ['/loans/new', 'Kredyty', 'Zobowiązania'],
    ['/investments/costs', 'Koszty', 'Inwestowanie'],
  ]) {
    await page.goto(url!);
    await expect(nav.locator('[aria-current=page]')).toHaveText(open!);
    await expect(nav.locator('section.open .head')).toHaveText(pillar!);
  }

  // The picked kind of account goes along to the next screen of Investments.
  await page.goto('/investments/assets?wrapper=regular');
  await expect(page.getByRole('heading', { name: 'Aktywa', level: 1 })).toBeVisible();
  await nav.getByRole('link', { name: 'Wyniki' }).click();
  await expect(page).toHaveURL(/\/investments\/results\?wrapper=regular$/);
});

test('every view has an address, the picked month goes along and Back returns to the one before', async ({
  page,
}) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([['2026-11-01', 'BIEDRONKA', '', -50]]));
  await page.goto('/budget?month=2026-11');
  const views = page.locator('[aria-label="Widoki: Budżet"]:visible');
  await views.getByRole('link', { name: 'Miesiąc' }).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/budget\/spending\?month=2026-11$/);
  await expect(views.locator('[aria-current=page]')).toHaveText('Wydatki');
  await page.goBack();
  await expect(page).toHaveURL(/\/budget\?month=2026-11$/);
  await expect(views.locator('[aria-current=page]')).toHaveText('Miesiąc');
});

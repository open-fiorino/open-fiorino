import { randomBytes, scryptSync } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { shiftMonth } from '../apps/api/src/common/dates';
import { joinHousehold, mbankFile, noSidewaysScroll, signUp, startEnvelopes, uploadBank } from './helpers';
import { ownServer } from './own-server';

/** The screen of envelopes; the sums themselves have tests of the API in `envelope-money.spec.ts`. */

type Rows = Parameters<typeof mbankFile>[0];
const NOW = new Date().toISOString().slice(0, 7);
const NEXT = shiftMonth(NOW, 1);
const nameOf = (m: string) =>
  new Intl.DateTimeFormat('pl-PL', { month: 'long', timeZone: 'UTC' }).format(new Date(`${m}-01`));

/** Three months to average and the present one. The first day of a month has always come. */
const ROWS: Rows = [-3, -2, -1, 0].flatMap((back) => {
  const m = shiftMonth(NOW, back);
  return [
    [`${m}-01`, 'Wynagrodzenie', 'Firma Przykład', 7200],
    [`${m}-01`, 'BIEDRONKA 12', '', -900],
    [`${m}-01`, 'ORLEN 7', '', back ? -250 : -290],
    [`${m}-01`, 'NETFLIX.COM', '', -43],
    [`${m}-01`, 'Pracownia Mak', '', -120],
    [`${m}-01`, 'Stolarnia Przykład', '', -60],
  ] as Rows;
});

const month = async (page: Page, m = NOW) => (await page.request.get(`/api/envelopes?month=${m}`)).json();
const upload = async (page: Page, rows = ROWS) =>
  expect((await uploadBank(page.request, mbankFile(rows))).ok()).toBe(true);
const tile = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name} `) });
const amount = (page: Page, name: string) => page.getByRole('textbox', { name: `Kwota: ${name}` });
const zloty = (n: number) =>
  n.toLocaleString('pl-PL', { style: 'currency', currency: 'PLN', useGrouping: 'always' });
const dialog = (page: Page) => page.getByRole('dialog');
const envelope = async (page: Page, name: string, sum: number, more: object = {}) => {
  const r = await page.request.post('/api/envelopes', { data: { month: NOW, name, amount: sum, ...more } });
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()).id as number;
};
const jar = async (page: Page, name: string, more: object) => {
  const r = await page.request.post('/api/savings/jars', { data: { name, ...more } });
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()).id as number;
};

test('one click gives working envelopes from a statement, and one over its amount is covered in two @phone', async ({
  page,
}) => {
  await signUp(page);
  await upload(page);
  await page.goto('/envelopes');
  await expect(page.getByRole('heading', { name: 'Koperty gotowe z Waszych wydatków' })).toBeVisible();
  await expect(amount(page, 'Jedzenie')).toHaveValue('900');
  await expect(amount(page, 'Transport')).toHaveValue('250');
  await noSidewaysScroll(page);
  const shown = (await page
    .getByRole('region', { name: 'Do rozdysponowania' })
    .locator('strong')
    .textContent())!;
  await page.getByRole('button', { name: 'Zaczynamy' }).click();
  await expect(page.getByText(new RegExp(`^Koperty na ${nameOf(NOW)} \\d{4} gotowe`))).toBeVisible();
  const pool = page.locator('button.pool');
  await expect(pool).toContainText(shown.trim());
  await noSidewaysScroll(page);

  const transport = tile(page, 'Transport');
  await expect(transport).toHaveAccessibleName(/40\szł za dużo/);
  await transport.click();
  await dialog(page)
    .getByRole('button', { name: /^Dołóż 40,00\szł$/ })
    .click();
  await dialog(page)
    .getByRole('button', { name: /^Do rozdysponowania/ })
    .click();
  await expect(page.getByText(/^40,00\szł: Do rozdysponowania → Transport\.$/)).toBeVisible();
  await expect(transport).toHaveAccessibleName(/0\szł z 290\szł/);
  const m = await month(page);
  expect(m.totals.over).toBe(0);
  await expect(pool.locator('strong')).toHaveText(zloty(m.money.pool));
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(transport).toHaveAccessibleName(/40\szł za dużo/);
  await noSidewaysScroll(page);
});

test('without a statement amounts are typed; a skipped envelope is not made', async ({ page }) => {
  await signUp(page);
  await page.goto('/envelopes');
  await expect(page.getByRole('heading', { name: 'Ile chcecie wydawać w miesiącu?' })).toBeVisible();
  await expect(page.getByText('Biedronka, Lidl, Żabka')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Wgraj wyciąg' })).toHaveAttribute('href', '/import?from=bank');
  await expect(amount(page, 'Jedzenie')).toHaveValue('');
  // The whole way with the keyboard.
  await amount(page, 'Jedzenie').focus();
  await page.keyboard.type('1900');
  await page.getByRole('button', { name: 'Pomiń: Transport' }).press('Enter');
  await page.getByRole('button', { name: 'Pomiń: Zdrowie' }).press('Enter');
  await page
    .getByRole('listitem')
    .filter({ hasText: 'Zdrowie' })
    .getByRole('button', { name: 'Przywróć' })
    .press('Enter');
  await expect(page.getByRole('button', { name: 'Pomiń: Zdrowie' })).toBeVisible();
  await page.getByRole('button', { name: 'Zaczynamy' }).press('Enter');
  await expect(tile(page, 'Jedzenie')).toHaveAccessibleName(/1\s900\szł z 1\s900\szł/);
  await expect(tile(page, 'Zdrowie')).toBeVisible();
  await expect(tile(page, 'Transport')).toHaveCount(0);
  await upload(page, [[`${NOW}-01`, 'ORLEN 7', '', -50]]);
  await page.reload();
  await expect(tile(page, 'Bez koperty')).toContainText(/50\szł/);
});

test('money goes the same way by dragging and by the button, and comes back', async ({ page }) => {
  await signUp(page);
  await upload(page, [[`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 5000]]);
  await envelope(page, 'Jedzenie', 1000);
  await envelope(page, 'Hobby', 200);
  await jar(page, 'Wakacje', { target: 3000, initial: 400, monthly: 0 });
  await page.goto('/envelopes');
  const drag = async (from: string, to: import('@playwright/test').Locator) => {
    const a = (await tile(page, from).boundingBox())!;
    const b = (await to.boundingBox())!;
    await page.mouse.move(a.x + 30, a.y + 40);
    await page.mouse.down();
    await page.mouse.move(a.x + 60, a.y + 60);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
    await expect(page.locator('.aim')).toHaveCount(1);
    await page.mouse.up();
  };
  const states: unknown[] = [];
  const before = await month(page);

  await drag('Jedzenie', tile(page, 'Hobby'));
  await expect(dialog(page).getByLabel('Kwota')).toHaveValue('100');
  await dialog(page).getByLabel('Kwota').fill('150.5');
  await dialog(page).getByRole('button', { name: 'Przenieś' }).click();
  await expect(page.getByText(/^150,50\szł: Jedzenie → Hobby\.$/)).toBeVisible();
  states.push(await month(page));
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(tile(page, 'Hobby')).toHaveAccessibleName(/200\szł z 200\szł/);
  expect(await month(page)).toEqual(before);

  await tile(page, 'Jedzenie').focus();
  await page.keyboard.press('Enter');
  await dialog(page).getByRole('button', { name: 'Przenieś pieniądze' }).press('Enter');
  await dialog(page)
    .getByRole('button', { name: /^Hobby/ })
    .press('Enter');
  await dialog(page).getByLabel('Kwota').fill('150.5');
  await page.keyboard.press('Enter');
  await expect(page.getByText(/^150,50\szł: Jedzenie → Hobby\.$/)).toBeVisible();
  states.push(await month(page));
  expect(states[0]).toEqual(states[1]);

  // To the money to distribute, and from a jar; Escape in the middle changes nothing.
  await drag('Wakacje', page.locator('button.pool'));
  await dialog(page).getByRole('button', { name: 'Przenieś' }).click();
  await expect(page.getByText(/^100,00\szł: Wakacje → Do rozdysponowania\.$/)).toBeVisible();
  await expect(tile(page, 'Wakacje')).toContainText(/300\szł/);
  const a = (await tile(page, 'Jedzenie').boundingBox())!;
  await page.mouse.move(a.x + 30, a.y + 40);
  await page.mouse.down();
  await page.mouse.move(a.x + 400, a.y + 60, { steps: 3 });
  await page.keyboard.press('Escape');
  await expect(page.locator('.ghost')).toHaveCount(0);
  await page.mouse.up();
  await expect(dialog(page)).toHaveCount(0);
  // More than there is does not go.
  await drag('Hobby', tile(page, 'Jedzenie'));
  await dialog(page).getByLabel('Kwota').fill('9000');
  await dialog(page).getByRole('button', { name: 'Przenieś' }).click();
  await expect(dialog(page).getByLabel('Kwota')).toHaveAttribute('aria-invalid', 'true');
});

test('amounts of the next month leave this one alone, and typed ones are not lost by accident', async ({
  page,
}) => {
  await signUp(page);
  await upload(page);
  await startEnvelopes(page.request, NOW);
  const now = await month(page);
  await page.goto(`/envelopes?month=${NEXT}`);
  await expect(
    page.getByText(new RegExp(`^${nameOf(NEXT)} \\d{4} ma na razie takie kwoty jak`)),
  ).toBeVisible();
  await page.getByRole('button', { name: `Ustaw ${nameOf(NEXT)}` }).click();
  await expect(page).toHaveURL(/set=1/);
  const pool = page.getByRole('region', { name: 'Do rozdysponowania' }).locator('strong');
  const first = (await month(page, NEXT)).money.pool;
  await expect(pool).toHaveText(zloty(first));
  await amount(page, 'Jedzenie').fill('1000.55');
  await expect(pool).toHaveText(zloty(first - 100.55));

  // Leaving asks; staying keeps what was typed.
  let asked = 0;
  page.on('dialog', (d) => {
    asked++;
    void d.dismiss();
  });
  await page
    .getByRole('navigation', { name: 'Główna nawigacja' })
    .getByRole('link', { name: 'Budżet' })
    .click();
  await expect.poll(() => asked).toBe(1);
  await expect(amount(page, 'Jedzenie')).toHaveValue('1000.55');

  await page.getByRole('button', { name: `Tylko ${nameOf(NEXT)}` }).click();
  await page.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText(new RegExp(`^Kwoty na ${nameOf(NEXT)} \\d{4} zapisane`))).toBeVisible();
  await expect(tile(page, 'Jedzenie')).toContainText(/z 1\s000,55\szł/);
  await expect(page.locator('button.pool')).toContainText(zloty(first - 100.55));
  expect((await month(page, NEXT)).money.pool).toBeCloseTo(first - 100.55, 2);
  expect(await month(page)).toEqual(now);
  const after = (await month(page, shiftMonth(NOW, 2))).envelopes.find(
    (e: { name: string }) => e.name === 'Jedzenie',
  );
  expect(after.amount).toBe(900);

  // The shortcuts, then Cancel, change nothing.
  await page.goto(`/envelopes?month=${NEXT}&set=1`);
  await page.getByRole('button', { name: 'Wyzeruj' }).click();
  await expect(amount(page, 'Jedzenie')).toHaveValue('0');
  await page.getByRole('button', { name: 'Średnia z 3 miesięcy' }).click();
  await expect(amount(page, 'Jedzenie')).toHaveValue('900');
  await page.getByRole('button', { name: 'Anuluj' }).click();
  await expect(tile(page, 'Jedzenie')).toContainText(/z 1\s000,55\szł/);
  expect(asked).toBe(1);
});

test('shops without an envelope are assigned one by one; an envelope shows what goes to it @phone', async ({
  page,
}) => {
  await signUp(page);
  await upload(page);
  await startEnvelopes(page.request, NOW);
  await envelope(page, 'Hobby', 200);
  await page.goto('/envelopes');
  await tile(page, 'Bez koperty').click();
  await expect(dialog(page)).toContainText('Pracownia Mak');
  await expect(dialog(page)).toContainText('Zostało sklepów: 2');
  await noSidewaysScroll(page);
  await dialog(page).getByRole('button', { name: 'Hobby' }).click();
  await expect(dialog(page)).toContainText('Stolarnia Przykład');
  await dialog(page).getByRole('button', { name: 'Cofnij' }).click();
  await expect(dialog(page)).toContainText('Pracownia Mak');
  await dialog(page).getByRole('button', { name: 'Hobby' }).click();
  await dialog(page).getByRole('button', { name: 'Zakupy' }).click();
  await expect(dialog(page)).toContainText('Wszystko ma swoją kopertę.');
  await dialog(page).getByRole('button', { name: 'Zamknij' }).click();
  await expect(tile(page, 'Bez koperty')).toHaveCount(0);
  await expect(tile(page, 'Hobby')).toHaveAccessibleName(/80\szł z 200\szł/);

  // One purchase as an exception: both envelopes change, the next one goes where it used to.
  await tile(page, 'Hobby').click();
  await dialog(page).getByRole('button', { name: 'Przenieś ten zakup: Pracownia Mak' }).first().click();
  await expect(dialog(page)).toContainText('Tylko ten jeden. Następne trafią jak dotąd do: Hobby.');
  await dialog(page).getByRole('button', { name: 'Zdrowie' }).click();
  await expect(tile(page, 'Hobby')).toHaveAccessibleName(/200\szł z 200\szł/);
  await uploadBank(page.request, mbankFile([[`${NOW}-01`, 'Pracownia Mak', '', -30]], undefined, 'b.csv'));
  await page.reload();
  await expect(tile(page, 'Hobby')).toHaveAccessibleName(/170\szł z 200\szł/);

  // A shop of another envelope moves here and the app says from where; its look changes too.
  await tile(page, 'Hobby').click();
  await dialog(page).getByRole('button', { name: 'Zmień' }).click();
  await dialog(page).getByLabel('Sklep albo słowo z opisu').fill('stolarnia przykład');
  await dialog(page).getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(dialog(page).getByText(/trafia teraz tutaj, wcześniej do: Zakupy\./)).toBeVisible();
  await dialog(page).getByLabel('Nazwa').fill('Warsztat');
  await dialog(page).getByRole('button', { name: 'niebieski', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'prezent', exact: true }).click();
  await noSidewaysScroll(page);
  await dialog(page).getByRole('button', { name: 'Zapisz' }).click();
  await expect(tile(page, 'Warsztat')).toBeVisible();
  const m = await month(page);
  const workshop = m.envelopes.find((e: { name: string }) => e.name === 'Warsztat');
  expect(workshop).toMatchObject({ color: 3, icon: 'gift', spent: 90 });

  // Budget, its ring and Reports have the colour of the envelope.
  const budget = await (await page.request.get(`/api/budget?month=${NOW}`)).json();
  expect(budget.groups.find((g: { name: string }) => g.name === 'Warsztat').color).toBe(3);
  await page.request.patch('/api/layout/features', { data: { reports: true } });
  const report = await (await page.request.get(`/api/reports/${NOW.slice(0, 4)}`)).json();
  expect(report.categories.rows.find((c: { name: string }) => c.name === 'Warsztat').color).toBe(3);
});

test('a new envelope, a payment and a jar come from one button', async ({ page }) => {
  await signUp(page);
  await envelope(page, 'Jedzenie', 100);
  await upload(page, [[`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 5000]]);
  await page.goto('/envelopes');
  const add = page.getByRole('button', { name: 'Nowa koperta' });
  await add.click();
  await dialog(page)
    .getByRole('button', { name: /^Skarbonka/ })
    .click();
  await dialog(page).getByLabel('Nazwa').fill('Rower');
  await dialog(page).getByLabel('Kwota na miesiąc').fill('200');
  await dialog(page).getByRole('button', { name: 'Dodaj' }).click();
  await expect(tile(page, 'Rower')).toContainText(/\+200\szł co miesiąc/);

  await add.click();
  await dialog(page)
    .getByRole('button', { name: /^Stała opłata/ })
    .click();
  const payment = page.getByRole('dialog', { name: 'Dodaj stałą płatność' });
  await payment.getByLabel('Nazwa').fill('Prąd');
  await payment.getByRole('button', { name: 'Zmienia się' }).click();
  await payment.getByLabel('Mniej więcej').fill('180');
  await payment.getByLabel('Następna płatność').fill(`${NOW}-28`);
  await payment.getByRole('button', { name: 'Dodaj' }).click();
  const fixed = page.locator('button.fixed');
  await expect(fixed).toContainText(/ok\. 180,00\szł/);
  await expect(fixed).toContainText('najbliższa: Prąd');

  // The real amount typed before the statement comes changes the sum.
  await fixed.click();
  await dialog(page)
    .getByRole('button', { name: /^czeka: Prąd/ })
    .click();
  await dialog(page)
    .getByLabel(/^Faktyczna kwota/)
    .fill('212.4');
  await dialog(page).getByRole('button', { name: 'Zapisz' }).click();
  await expect(fixed).toContainText(/212,40\szł/);
  await expect(fixed).not.toContainText('ok.');
  // One number on Envelopes, Payments and the dashboard.
  expect((await month(page)).fixed.amount).toBe(212.4);
});

test('fixed costs before any payment is confirmed come from spending and lead to the regular payments @phone', async ({
  browser,
  page,
}) => {
  await signUp(page);
  await envelope(page, 'Jedzenie', 900);
  const fixed = page.locator('button.fixed');
  await page.goto('/envelopes');
  await expect(fixed).toContainText('Nie ma jeszcze żadnej opłaty');

  await upload(page);
  await page.reload();
  await expect(fixed).toContainText(zloty(43));
  await expect(fixed).toContainText('Z wydatków tego miesiąca');
  await expect(fixed).not.toContainText('Nie ma jeszcze żadnej opłaty');
  await fixed.click();
  await dialog(page).getByRole('link', { name: 'Dodaj stałe płatności, a przypomnimy o terminach' }).click();
  await expect(page).toHaveURL(/\/bills\/regular$/);

  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  const viewer = await (await browser.newContext()).newPage();
  await signUp(viewer);
  await joinHousehold(viewer, householdId, 'viewer');
  await viewer.goto('/envelopes');
  await expect(viewer.locator('button.fixed')).toContainText('Z wydatków tego miesiąca');
  await viewer.locator('button.fixed').click();
  await expect(dialog(viewer)).toContainText('Inne opłaty');
  await expect(dialog(viewer).getByText('Dodaj stałe płatności')).toHaveCount(0);

  const bill = await page.request.post('/api/bills', {
    data: {
      name: 'Netflix',
      amount: 43,
      cycle: 'monthly',
      anchor: `${NOW}-01`,
      varies: false,
      pattern: 'NETFLIX',
    },
  });
  expect(bill.ok(), await bill.text()).toBe(true);
  await page.goto(`/envelopes?month=${NEXT}`);
  await expect(fixed).toContainText('najbliższa: Netflix');
  await expect(fixed).not.toContainText('Z wydatków tego miesiąca');
  await fixed.click();
  await expect(dialog(page).getByText('Dodaj stałe płatności')).toHaveCount(0);
});

test('who only looks changes nothing, and a child sees only what is theirs', async ({ browser, page }) => {
  await signUp(page);
  await upload(page);
  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  const [viewer, child] = [
    await (await browser.newContext()).newPage(),
    await (await browser.newContext()).newPage(),
  ];
  for (const [p, role] of [
    [viewer, 'viewer'],
    [child, 'child'],
  ] as const) {
    await signUp(p);
    (p as Page & { person?: number }).person = await joinHousehold(p, householdId, role);
  }
  await envelope(page, 'Jedzenie', 900);
  await envelope(page, 'Kieszonkowe', 100, { userId: (child as Page & { person?: number }).person });
  await jar(page, 'Wakacje', { initial: 400 });

  await viewer.goto('/envelopes');
  await expect(tile(viewer, 'Jedzenie')).toBeVisible();
  await expect(viewer.getByText('do rozdysponowania')).toBeVisible();
  for (const name of [/^Nowa koperta$/, /Rozdziel/, /^Ustaw /])
    await expect(viewer.getByRole('button', { name })).toHaveCount(0);
  await expect(viewer.locator('[data-src], [data-dst]')).toHaveCount(0);
  await tile(viewer, 'Jedzenie').click();
  await expect(dialog(viewer).getByRole('textbox')).toHaveCount(0);
  await expect(dialog(viewer).getByRole('button', { name: /Przenieś|Dołóż|Zapisz/ })).toHaveCount(0);
  await viewer.goto('/envelopes?set=1');
  await expect(tile(viewer, 'Jedzenie')).toBeVisible();
  await expect(viewer.getByRole('button', { name: 'Zapisz' })).toHaveCount(0);

  await child.goto('/envelopes');
  await expect(tile(child, 'Kieszonkowe')).toBeVisible();
  await expect(tile(child, 'Jedzenie')).toHaveCount(0);
  await expect(tile(child, 'Wakacje')).toHaveCount(0);
  await expect(child.getByText('do rozdysponowania')).toHaveCount(0);
  await expect(child.getByRole('region', { name: 'Miesiąc w skrócie' })).toHaveCount(0);
});

test('text on every colour can be read, and a state is told by a word', async ({ page }) => {
  await signUp(page);
  await upload(page);
  for (let color = 0; color < 8; color++) await envelope(page, `Koperta ${color}`, 100, { color });
  await envelope(page, 'Jedzenie', 100, { color: 4 });
  await jar(page, 'Wakacje', { target: 3000, initial: 400 });
  await page.goto('/envelopes');
  await expect(tile(page, 'Jedzenie')).toContainText('za dużo');
  const check = async () => {
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze();
    expect(violations.map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`)).toEqual([]);
  };
  await check();
  await tile(page, 'Koperta 6').click();
  await check();
  await dialog(page).getByRole('button', { name: 'Zmień' }).click();
  await check();
});

test('twelve envelopes are eight slices and the rest together, all of them in the list @phone', async ({
  page,
}) => {
  await signUp(page);
  const { accountId } = await (
    await uploadBank(page.request, mbankFile([[`${NOW}-01`, 'Premia', '', 9]]))
  ).json();
  const names = Array.from({ length: 12 }, (_, i) => `Cel ${String(i + 1).padStart(2, '0')}`);
  for (const [i, name] of names.entries()) {
    await envelope(page, name, 100, { color: i % 8 });
    const { envelopes } = await month(page);
    const categoryId = envelopes.find((e: { name: string }) => e.name === name).categories[0].id;
    await page.request.post('/api/bank/transactions', {
      data: { accountId, date: `${NOW}-01`, amount: -10 * (i + 1), description: `Zakup ${name}`, categoryId },
    });
  }
  await page.goto('/budget/spending');
  await expect(page.locator('ui-ring path')).toHaveCount(9);
  await expect(page.getByRole('listitem').filter({ hasText: 'Pozostałe' })).toHaveCount(0);
  const rows = page.locator('.groups > li');
  await expect(rows).toHaveCount(12);
  const row = page.getByRole('button', { name: /^Cel 02/ });
  await row.press('Enter');
  await expect(page.locator('ui-ring')).toContainText('Cel 02');
  await expect(rows.nth(1)).toContainText('Zakup Cel 02');
  await page.locator('ui-ring path').nth(7).click();
  await expect(page.locator('ui-ring')).toContainText('Cel 12');
  await noSidewaysScroll(page);
  const b = await (await page.request.get(`/api/budget?month=${NOW}`)).json();
  expect(b.groups.reduce((s: number, g: { amount: number }) => s + g.amount, 0)).toBe(780);
  expect((await month(page)).money.spent).toBe(780);
});

test('a home from before the change keeps its envelopes, its Buffer becomes a jar, and it goes the whole way', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const dir = 'apps/api/migrations';
  const server = await ownServer('before', {}, async (db) => {
    await db.query('CREATE TABLE migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    for (const file of readdirSync(dir)
      .sort()
      .filter((f) => f.endsWith('.sql') && f < '202612251400')) {
      await db.query(readFileSync(`${dir}/${file}`, 'utf8'));
      await db.query('INSERT INTO migrations (name) VALUES ($1)', [file]);
    }
    const salt = randomBytes(16);
    const one = async (query: string, params: unknown[] = []) => (await db.query(query, params)).rows[0].id;
    const home = await one(`INSERT INTO households (name, bank_ready) VALUES ('Dom', true) RETURNING id`);
    await db.query(
      `INSERT INTO users (household_id, role, email, name, password_hash) VALUES ($1, 'owner', 'ola@example.com', 'Ola', $2)`,
      [home, `${salt.toString('hex')}:${scryptSync('correct-horse', salt, 64).toString('hex')}`],
    );
    const category = (key: string, name: string) =>
      one('INSERT INTO categories (household_id, key, name) VALUES ($1, $2, $3) RETURNING id', [
        home,
        key,
        name,
      ]);
    const food = await category('food', 'Jedzenie i zakupy');
    const out = await category('eatingOut', 'Restauracje');
    const clothes = await category('clothes', 'Ubrania');
    const make = async (name: string, sum: number, buffer: boolean, categories: number[]) => {
      const id = await one(
        `INSERT INTO envelopes (household_id, name, grp, buffer) VALUES ($1, $2, 'daily', $3) RETURNING id`,
        [home, name, buffer],
      );
      await db.query('INSERT INTO envelope_plans (envelope_id, month, amount) VALUES ($1, $2, $3)', [
        id,
        `${NOW}-01`,
        sum,
      ]);
      for (const c of categories)
        await db.query('INSERT INTO envelope_categories (category_id, envelope_id) VALUES ($1, $2)', [c, id]);
    };
    await make('Jedzenie', 1500, false, [food, out]);
    await make('Ubrania', 300, false, [clothes]);
    await make('Bufor', 640, true, []);
    await db.query(
      `INSERT INTO jars (household_id, name, target, monthly, start, due, initial) VALUES ($1, 'Wakacje', 6000, 500, $2, $3, 1000)`,
      [home, `${shiftMonth(NOW, -2)}-01`, `${shiftMonth(NOW, 12)}-01`],
    );
  });
  try {
    const page = await (await browser.newContext({ baseURL: server.baseURL })).newPage();
    const login = await page.request.post('/api/auth/login', {
      data: { email: 'ola@example.com', password: 'correct-horse' },
    });
    expect(login.ok()).toBe(true);
    await upload(page, [
      [`${NOW}-01`, 'Wynagrodzenie', 'Firma Przykład', 7000],
      [`${NOW}-01`, 'LIDL', '', -100],
      [`${NOW}-01`, 'KFC', '', -40],
      [`${NOW}-01`, 'ZARA', '', -350],
    ]);
    await page.goto('/envelopes');
    await expect(tile(page, 'Jedzenie')).toHaveAccessibleName(/1\s360\szł z 1\s500\szł/);
    await expect(tile(page, 'Na niespodzianki')).toContainText(/640\szł/);
    await expect(tile(page, 'Wakacje')).toBeVisible();
    await expect(page.getByText(/Bufor/)).toHaveCount(0);

    await expect(page.getByRole('heading', { name: 'Połączyć kategorie?' })).toBeVisible();
    await page.getByRole('checkbox', { name: /→ Zakupy$/ }).uncheck();
    await page.getByRole('button', { name: 'Połącz' }).click();
    await expect(page.getByText('Kategorie połączone.')).toBeVisible();
    await expect(tile(page, 'Jedzenie')).toHaveAccessibleName(/1\s360\szł z 1\s500\szł/);
    await expect(tile(page, 'Ubrania')).toBeVisible();
    // What was left out is asked about once more, and declining ends it.
    await page.getByRole('button', { name: 'Zostaw jak jest' }).click();
    // The answer is saved before the page opens again.
    await expect(page.getByRole('heading', { name: 'Połączyć kategorie?' })).toHaveCount(0);
    await page.reload();
    await expect(tile(page, 'Ubrania')).toHaveAccessibleName(/50\szł za dużo/);
    await expect(page.getByRole('heading', { name: 'Połączyć kategorie?' })).toHaveCount(0);

    await tile(page, 'Ubrania').click();
    await dialog(page)
      .getByRole('button', { name: /^Dołóż/ })
      .click();
    await dialog(page)
      .getByRole('button', { name: /^Na niespodzianki/ })
      .click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(tile(page, 'Na niespodzianki')).toContainText(/590\szł/);
    await expect(tile(page, 'Ubrania')).toHaveAccessibleName(/0\szł z 350\szł/);
    await page.goto('/dashboard');
    await expect(page.getByTestId('budget')).toContainText(/1\s360\szł/);
  } finally {
    await server.stop();
  }
});

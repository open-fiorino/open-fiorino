import { randomUUID } from 'node:crypto';
import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import { joinHousehold, setLevel, signUp, upload, xtbFile } from './helpers';

/** The fake price source: every symbol swings the same way. */
const fakeClose = (date: string) =>
  100 + 40 * Math.sin(((Date.parse(date) - Date.parse('2015-01-01')) / 86_400_000 / 730) * 2 * Math.PI);
const at = (day: string) => Math.round(fakeClose(day) * 100) / 100;
const buy = (symbol: string, day: string, n: number) =>
  [
    'Stock purchase',
    symbol,
    `${day}T10:00:00`,
    -Math.round(n * at(day) * 100) / 100,
    `OPEN BUY ${n} @ ${at(day).toFixed(2)}`,
  ] as const;
const sell = (symbol: string, day: string, n: number) =>
  [
    'Stock sale',
    symbol,
    `${day}T10:00:00`,
    Math.round(n * at(day) * 100) / 100,
    `CLOSE BUY ${n} @ ${at(day).toFixed(2)}`,
  ] as const;

const HISTORY: Parameters<typeof xtbFile>[0] = [
  ['Deposit', null, '2024-03-04T08:00:00', 30000, 'Blik'],
  [...buy('AAA.PL', '2024-03-04', 60)],
  [...buy('CCC.PL', '2025-01-06', 40)],
  [...sell('CCC.PL', '2025-06-02', 40)],
  [...buy('BBB.PL', '2025-02-03', 90)],
];

const nb = (s: string) => s.replaceAll(' ', ' ');

async function settled(request: APIRequestContext) {
  await expect
    .poll(async () => (await (await request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
}

async function withHistory(page: Page) {
  await signUp(page);
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await settled(page.request);
}

async function operationOf(request: APIRequestContext, symbol: string, type: string) {
  const { items } = await (await request.get('/api/investments/operations?pageSize=50')).json();
  return items.find((o: { symbol: string; type: string }) => o.symbol === symbol && o.type === type) as {
    id: number;
  };
}

const AMOUNTS = /zł|PLN|quantity|value|result|amount|cost/;

test('the portfolio card shows the return the app puts beside the market @phone', async ({ page }) => {
  await withHistory(page);
  await page.goto('/investments');
  await page.getByRole('button', { name: 'Opcje wykresu' }).click();
  await page.getByLabel('Porównaj z rynkiem').check();
  const own = page.locator('ui-stat', { hasText: 'Twoje wybory' }).locator('strong');
  await expect(own).toBeVisible();
  const ownText = nb((await own.textContent())!.trim());
  const marketText = nb(
    (await page.locator('ui-stat', { hasText: 'Rynek' }).locator('strong').textContent())!.trim(),
  );

  const answers: unknown[] = [];
  page.on('response', async (r) => {
    if (r.url().includes('/api/investments/series/card')) answers.push(await r.json());
  });
  await page.getByRole('button', { name: 'Udostępnij wynik portfela' }).click();
  const dialog = page.getByRole('dialog', { name: 'Udostępnij: mój portfel' });
  const picture = dialog.getByRole('img', { name: /^Mój portfel/ });
  await expect(picture).toHaveAttribute(
    'aria-label',
    `Mój portfel: ${ownText} od marca 2024.`.replace(' ', ' ').replace(' ', ' '),
  );
  expect(nb((await picture.getAttribute('aria-label'))!)).toBe(`Mój portfel: ${ownText} od marca 2024.`);
  await expect.poll(() => answers.length).toBe(1);
  const [answer] = answers as { amounts: unknown }[];
  expect(answer!.amounts).toBeNull();
  expect(JSON.stringify({ ...answer, amounts: undefined })).not.toMatch(AMOUNTS);

  await dialog.getByRole('button', { name: 'Porównaj' }).click();
  expect(marketText).toMatch(/^[+−]\d+,\d%$/);

  await dialog.getByRole('button', { name: 'Kwoty' }).click();
  await expect(dialog.getByText('Kwoty zobaczy każdy, kto zobaczy post.')).toBeVisible();
  await expect(dialog.getByRole('img', { name: /zł/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Udostępnij', exact: true })).toBeEnabled();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Udostępnij wynik portfela' }).click();
  await expect(dialog.getByRole('button', { name: 'Procenty' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByText('Kwoty zobaczy każdy, kto zobaczy post.')).toBeHidden();
  await expect(picture).toBeVisible();
});

test('the purchase card shows the prices of the panel and ends on the day of the last sale', async ({
  page,
}) => {
  await withHistory(page);
  const held = await operationOf(page.request, 'BBB.PL', 'buy');
  const detail = await (await page.request.get(`/api/investments/operations/${held.id}`)).json();
  const card = await (await page.request.get(`/api/investments/operations/${held.id}/card`)).json();
  expect(card).toMatchObject({
    date: '2025-02-03',
    end: null,
    paid: detail.sharePrice,
    price: detail.purchase.price,
  });
  expect(card.change).toBeCloseTo(detail.purchase.price / detail.sharePrice - 1, 5);
  expect(card.amounts).toBeNull();
  expect(JSON.stringify(card)).not.toMatch(/quantity|value|result|"90"/);
  const withAmounts = await (
    await page.request.get(`/api/investments/operations/${held.id}/card?amounts=1`)
  ).json();
  expect(withAmounts.amounts).toMatchObject({
    quantity: 90,
    result: detail.purchase.result,
    value: detail.purchase.value,
  });

  const sold = await operationOf(page.request, 'CCC.PL', 'buy');
  const gone = await (await page.request.get(`/api/investments/operations/${sold.id}/card`)).json();
  expect(gone.end).toBe('2025-06-02');
  expect(gone.prices.at(-1).date <= '2025-06-02').toBe(true);
  expect(gone.price).toBeCloseTo(at('2025-06-02'), 2);

  const sale = await operationOf(page.request, 'CCC.PL', 'sell');
  expect((await page.request.get(`/api/investments/operations/${sale.id}/card`)).status()).toBe(404);

  await page.goto(`/investments/operations?operation=${held.id}`);
  const panel = page.getByRole('dialog', { name: /^Zakup/ });
  await panel.getByRole('button', { name: 'Udostępnij ten zakup' }).click();
  const dialog = page.getByRole('dialog', { name: 'Udostępnij: zakup akcji' });
  const percent = nb(`${(card.change * 100).toFixed(1).replace('.', ',').replace('-', '−')}%`);
  await expect(dialog.getByRole('img', { name: new RegExp(percent.replace('+', '\\+')) })).toBeVisible();
  await expect(dialog.getByRole('img', { name: /od 3 lutego 2025/ })).toBeVisible();

  await page.goto(`/investments/operations?operation=${sale.id}`);
  await expect(page.getByRole('dialog', { name: /^Sprzedaż/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Udostępnij ten zakup' })).toHaveCount(0);
});

async function person(browser: Browser) {
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name: 'Jan' },
  });
  return { page, id: (await r.json()).id as number };
}

test('no card of a purchase the person does not see in full', async ({ page, browser }) => {
  await withHistory(page);
  const me = await (await page.request.get('/api/auth/me')).json();
  const held = await operationOf(page.request, 'BBB.PL', 'buy');
  const { accountId } = await (await page.request.get(`/api/investments/operations/${held.id}`)).json();
  const jan = await person(browser);
  await joinHousehold(jan.page, me.householdId, 'viewer');
  await setLevel(jan.id, 'broker', accountId, 'balance');

  expect((await jan.page.request.get(`/api/investments/operations/${held.id}/card`)).status()).toBe(404);
  await jan.page.goto(`/investments/operations?operation=${held.id}`);
  await expect(jan.page.getByRole('dialog').getByRole('alert')).toBeVisible();
  await expect(jan.page.getByRole('button', { name: 'Udostępnij ten zakup' })).toHaveCount(0);

  const card = await (await jan.page.request.get('/api/investments/series/card?all=1')).json();
  expect(card.dates).toEqual([]);
  await jan.page.close();
});

test('the year card shows the result of the year the results page shows @phone', async ({ page }) => {
  await withHistory(page);
  await page.goto('/investments/results?year=2025');
  const months = page.getByTestId('months');
  await expect(months).toContainText('Razem');
  const together = /Razem ([+−][\d ]+ zł)/.exec(nb((await months.textContent())!).replace(/\s+/g, ' '))![1]!;

  const answers: { amounts: unknown; months: unknown[]; bought: number }[] = [];
  page.on('response', async (r) => {
    if (r.url().includes('/api/investments/series/year-card')) answers.push(await r.json());
  });
  await months.getByRole('button', { name: 'Udostępnij rok 2025' }).click();
  const dialog = page.getByRole('dialog', { name: 'Udostępnij: mój rok 2025' });
  const picture = dialog.getByRole('img', { name: /^Mój rok 2025/ });
  await expect(picture).toHaveAttribute(
    'aria-label',
    /^Mój rok 2025: [+−]\d+,\d%, od stycznia do grudnia\.$/,
  );
  await expect.poll(() => answers.length).toBe(1);
  const [answer] = answers;
  expect(answer!.amounts).toBeNull();
  expect(answer!.months).toHaveLength(12);
  expect(answer!.bought).toBe(2);
  expect(JSON.stringify({ ...answer, amounts: undefined })).not.toMatch(AMOUNTS);

  await dialog.getByRole('button', { name: 'Kwoty' }).click();
  await expect(dialog.getByText('Kwoty zobaczy każdy, kto zobaczy post.')).toBeVisible();
  await expect
    .poll(async () => nb((await picture.getAttribute('aria-label'))!).replace(/\s+/g, ' '))
    .toBe(`Mój rok 2025: ${together}, od stycznia do grudnia.`);
  await expect(dialog.getByRole('button', { name: 'Udostępnij', exact: true })).toBeEnabled();

  await page.goto('/investments/results?year=all');
  await expect(page.getByRole('button', { name: /^Udostępnij rok/ })).toHaveCount(0);
});

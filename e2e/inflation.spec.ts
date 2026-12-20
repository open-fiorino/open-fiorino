import { expect, type Page, test } from '@playwright/test';
import { signUp, upload, xtbFile } from './helpers';

const HISTORY: Parameters<typeof xtbFile>[0] = [
  ['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ['Stock purchase', 'AAA.PL', '2021-06-01T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ['Stock sell', 'AAA.PL', '2022-06-01T10:00:00', 650, 'CLOSE BUY 5 @ 130.00'],
];

async function ready(page: Page) {
  await signUp(page);
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  const other = xtbFile(
    [['Stock purchase', 'BBB.PL', '2023-03-01T10:00:00', -500, 'OPEN BUY 5 @ 100']],
    '1000002',
  );
  expect((await upload(page.request, other)).ok()).toBe(true);
  await expect
    .poll(async () => {
      const p = await (await page.request.get('/api/investments/portfolio')).json();
      return !p.syncing && p.inflation !== null;
    })
    .toBe(true);
}

test('the result after inflation follows the account and the period @phone', async ({ page }) => {
  await ready(page);
  await page.goto('/investments');
  await expect(page.getByRole('slider', { name: 'Zysk i strata dzień po dniu' })).toBeVisible();

  await page.getByRole('button', { name: 'Opcje wykresu' }).click();
  await page.getByLabel('Po inflacji').check();
  await expect(page.getByRole('slider', { name: 'Zysk i strata po inflacji, dzień po dniu' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /po inflacji$/ })).toBeVisible();

  await page.getByRole('group', { name: 'Okres' }).getByRole('button', { name: 'Rok', exact: true }).click();
  await expect(page.getByRole('slider', { name: /po inflacji/ })).toBeVisible();
  await page.getByLabel('Konta maklerskie').selectOption({ index: 1 });
  await expect(page).toHaveURL(/account=|wrapper=/);
  await expect(page.getByRole('heading', { name: /po inflacji$/ })).toBeVisible();

  await page.getByText('Jak liczymy').first().click();
  await expect(page.getByText(/Ostatni znany miesiąc: \p{L}+ \d{4}/u)).toBeVisible();
});

test('after inflation the purchases cost more and the value stays', async ({ page }) => {
  await ready(page);
  const account = (await (await page.request.get('/api/investments/portfolio')).json()).accounts[0].id;
  const get = async (q: string) =>
    (await page.request.get(`/api/investments/series?account=${account}${q}`)).json();
  const [nominal, real] = await Promise.all([get(''), get('&real=1')]);
  expect([nominal.real, real.real]).toEqual([false, true]);
  expect(real.value).toEqual(nominal.value);
  const last = nominal.dates.length - 1;
  expect(real.cost[last]).toBeGreaterThan(nominal.cost[last]);
  expect(real.bought[last]).toBeGreaterThan(nominal.bought[last]);
  expect(real.cost[0]).toBeCloseTo(nominal.cost[0], 2);
});

test('without data from Eurostat the switch is off and the chart still works', async ({ page }) => {
  await ready(page);
  await page.route('**/api/investments/portfolio*', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), inflation: null } });
  });
  await page.goto('/investments');
  await page.getByRole('button', { name: 'Opcje wykresu' }).click();
  await expect(page.getByLabel('Po inflacji')).toBeDisabled();
  await expect(page.getByText('Wynik po inflacji jest na razie niedostępny')).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Zysk i strata dzień po dniu' })).toBeVisible();
});

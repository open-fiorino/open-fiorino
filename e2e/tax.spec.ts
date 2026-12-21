import { expect, type Page, test } from '@playwright/test';
import { noSidewaysScroll, signUp, upload, xtbFile } from './helpers';

const HISTORY: Parameters<typeof xtbFile>[0] = [
  ['Deposit', null, '2024-01-02T08:00:00', 20000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2024-02-01T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ['Stock sale', 'AAA.PL', '2024-09-02T10:00:00', 600, 'CLOSE BUY 10 @ 60.00'],
  ['Stock purchase', 'BBB.PL', '2025-01-15T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ['Stock purchase', 'BBB.PL', '2025-06-16T10:00:00', -1200, 'OPEN BUY 10 @ 120.00'],
  ['Stock sale', 'BBB.PL', '2026-03-10T10:00:00', 2250.55, 'CLOSE BUY 15 @ 150.0367'],
  ['Stock purchase', 'KO.US', '2025-03-03T10:00:00', -2400, 'OPEN BUY 10 @ 60.00'],
  ['Dividend', 'KO.US', '2026-05-15T10:00:00', 40, 'KO.US USD 1.0000/ SHR'],
  ['Withholding Tax', 'KO.US', '2026-05-15T10:00:00', -6, 'KO.US USD WHT 15%'],
];

const pit = async (page: Page, year = 2026) => (await page.request.get(`/api/tax/pit38/${year}`)).json();

test('from the XTB history to the PIT-38 fields @phone', async ({ page }) => {
  await signUp(page);
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await page.goto('/tax');

  await expect(page.getByRole('heading', { name: 'Podatek za 2026' })).toBeVisible();
  // 2250.55 − (1000 + 600) = 650.55; loss of 2024 (400) taken at once: 250.55 → 251 zł × 19% = 47.69 → 48;
  // dividend 40 × 19% = 7.60 − 6 = 1.60 → 2 zł.
  const field = (key: string) => page.locator(`[data-field="${key}"]`);
  await expect(field('revenue')).toHaveText(/2\s?250,55\s*zł/);
  await expect(field('cost')).toHaveText(/1\s?600,00\s*zł/);
  await expect(field('deduction')).toHaveText(/400,00\s*zł/);
  await expect(field('base')).toHaveText(/251,00\s*zł/);
  await expect(field('taxDue')).toHaveText(/48,00\s*zł/);
  await expect(field('divDue')).toHaveText(/2,00\s*zł/);
  await expect(field('total')).toHaveText(/50,00\s*zł/);
  await expect(page.getByRole('row', { name: /Podatek należny/ })).toContainText('D · poz. 35');

  const sales = page.locator('app-sales-table');
  await expect(sales.getByRole('row')).toHaveCount(3);
  await expect(sales.locator('[data-sum="revenue"]')).toHaveText(await field('revenue').innerText());
  await expect(sales.locator('[data-sum="cost"]')).toHaveText(await field('cost').innerText());
  await expect(sales).toContainText('15 sty 2025: 10 szt.');
  await expect(sales).toContainText('16 cze 2025: 5 szt.');
  await noSidewaysScroll(page);

  await page.getByText('Porównanie z PIT-8C').click();
  await page.getByLabel('Przychód z PIT-8C').fill('2250.55');
  await page.getByLabel('Koszty z PIT-8C').fill('1590');
  await page.getByRole('button', { name: 'Porównaj' }).click();
  await expect(page.getByText('u nas więcej o 10,00 zł')).toBeVisible();
  await expect(page.getByText('zgodne')).toBeVisible();

  await expect(page.getByText(/nie doradztwo podatkowe/)).toBeVisible();
  const csv = await page.request.get('/api/tax/pit38/2026/csv');
  expect(csv.headers()['content-type']).toContain('text/csv');
  const text = await csv.text();
  expect(text).toContain('Przychód ze sprzedaży;C · poz. 20 i 26;2250,55');
  expect(text).toContain('nie doradztwo podatkowe');
});

test('a loss typed in by hand lowers the tax', async ({ page }) => {
  await signUp(page);
  await upload(page.request, xtbFile(HISTORY.filter((r) => !r[1]?.startsWith('AAA'))));
  await page.goto('/tax');
  await expect(page.locator('[data-field="base"]')).toHaveText(/651,00\s*zł/);

  await page.getByText('Straty z lat ubiegłych').click();
  await page.getByLabel('Rok straty').selectOption('2023');
  await page.getByLabel('Strata', { exact: true }).fill('2100');
  await page.getByLabel('Odliczone dotąd').fill('1500');
  await page.getByRole('button', { name: 'Zapisz stratę' }).click();
  // 1500 > half of 2100, so only the rest (600) is left and fits under the half.
  await expect(page.locator('[data-field="deduction"]')).toHaveText(/600,00\s*zł/);
  await expect(page.locator('[data-field="base"]')).toHaveText(/51,00\s*zł/);
  await expect(page.getByRole('row', { name: /2023/ })).toContainText('wpisana');
  // It holds data now, so it is open by itself.
  await page.reload();
  await expect(page.getByRole('row', { name: /2023/ })).toBeVisible();

  await page.getByRole('button', { name: 'Usuń stratę z 2023' }).click();
  await expect(page.locator('[data-field="base"]')).toHaveText(/651,00\s*zł/);
});

test('a sale without its purchase blocks the result and says what is missing', async ({ page }) => {
  await signUp(page);
  await upload(
    page.request,
    xtbFile([
      ['Stock purchase', 'CCC.PL', '2026-01-05T10:00:00', -500, 'OPEN BUY 5 @ 100.00'],
      ['Stock sale', 'CCC.PL', '2026-03-02T10:00:00', 1200, 'CLOSE BUY 8 @ 150.00'],
    ]),
  );
  await page.goto('/tax');
  await expect(page.getByText('Nie liczymy PIT-38 za 2026, bo brakuje danych.')).toBeVisible();
  await expect(page.getByText(/Sprzedaż 8 szt\. bez zakupu 3 szt\./)).toBeVisible();
  await expect(page.locator('[data-field]')).toHaveCount(0);
  expect((await page.request.get('/api/tax/pit38/2026/csv')).status()).toBe(400);
});

test('a dollar account goes through the NBP rate of the day before', async ({ page }) => {
  await signUp(page);
  const imp = await (
    await upload(
      page.request,
      xtbFile([
        ['Stock purchase', 'AAPL.US', '2026-04-07T15:00:00', -2100, 'OPEN BUY 15 @ 140.00'],
        ['Stock sale', 'AAPL.US', '2026-06-15T15:00:00', 2400, 'CLOSE BUY 15 @ 160.00'],
      ]),
    )
  ).json();
  await page.request.patch(`/api/investments/accounts/${imp.accountId}`, { data: { currency: 'USD' } });
  await expect.poll(async () => (await pit(page)).complete, { timeout: 15_000 }).toBe(true);
  const r = await pit(page);
  // The fake NBP rate is 4 on every working day.
  expect(r.sales[0].rate).toEqual({ rate: 4, date: '2026-06-12' });
  expect(r.revenue).toBe(9600);
  expect(r.cost).toBe(8400);
  await page.goto('/tax');
  await expect(page.locator('app-sales-table')).toContainText('po kursie NBP 4,0000 z 12 cze');
});

test('sales on IKE, IKZE, OKI and PPK stay out', async ({ page }) => {
  await signUp(page);
  const imp = await (
    await upload(
      page.request,
      xtbFile([
        ['Stock purchase', 'DDD.PL', '2026-01-05T10:00:00', -500, 'OPEN BUY 5 @ 100.00'],
        ['Stock sale', 'DDD.PL', '2026-03-02T10:00:00', 900, 'CLOSE BUY 5 @ 180.00'],
      ]),
    )
  ).json();
  expect((await pit(page)).revenue).toBe(900);
  for (const wrapper of ['ike', 'ikze', 'oki', 'ppk']) {
    await page.request.patch(`/api/investments/accounts/${imp.accountId}`, { data: { wrapper } });
    const r = await pit(page);
    expect(r.revenue, wrapper).toBe(0);
    expect(r.sales).toEqual([]);
  }
});

test('a year without checked rules is refused', async ({ page }) => {
  await signUp(page);
  const r = await page.request.get('/api/tax/pit38/2019');
  expect(r.status()).toBe(404);
  expect((await r.json()).message).toMatch(/Nie mamy jeszcze sprawdzonych zasad/);
});

test('fields with an amount come first, the rest after one press', async ({ page }) => {
  await signUp(page);
  await upload(page.request, xtbFile(HISTORY.filter((r) => r[1] === 'KO.US')));
  await page.goto('/tax');
  const filled = page.locator('[data-field]');
  await expect(page.locator('[data-field="divDue"]')).toBeVisible();
  await expect(page.locator('[data-field="revenue"]')).toHaveCount(0);
  const few = await filled.count();
  await expect(page.getByRole('list', { name: 'Skąd ta kwota' }).getByRole('listitem')).toHaveCount(1);
  await expect(page.getByLabel('Przychód z PIT-8C')).toBeHidden();
  await page.getByRole('button', { name: 'Pokaż wszystkie pola' }).click();
  await expect(page.locator('[data-field="revenue"]')).toHaveText(/^0,00/);
  const { fields } = await pit(page);
  await expect(filled).toHaveCount(fields.length);
  expect(few).toBeLessThan(fields.length);
  for (const f of fields)
    await expect(page.locator(`[data-field="${f.key}"]`)).toHaveText(
      new RegExp(`^${f.amount.toLocaleString('pl-PL', { minimumFractionDigits: 2 }).replace(/\s/g, '\\s')}`),
    );
});

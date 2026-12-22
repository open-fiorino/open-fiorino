import { expect, type Page, test } from '@playwright/test';
import { signUp, xtbFile } from './helpers';

async function load(page: Page, rows: Parameters<typeof xtbFile>[0], wrapper = 'regular') {
  await signUp(page);
  const r = await page.request.post('/api/imports/broker', { multipart: { file: xtbFile(rows), wrapper } });
  expect(r.ok(), await r.text()).toBe(true);
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  return (await r.json()).accountId as number;
}
const get = async (page: Page, path: string) => (await page.request.get(`/api/investments/${path}`)).json();

test('a fund has one share of the portfolio on every screen, and shares with free cash are the whole', async ({
  page,
}) => {
  await load(page, [
    ['Deposit', null, '2024-01-02T08:00:00', 5000, 'Blik'],
    ['Stock purchase', 'CDR.PL', '2024-01-03T10:00:00', -1000, 'OPEN BUY 10 @ 100'],
    ['Stock purchase', 'VWCE.DE', '2024-01-03T10:00:00', -2000, 'OPEN BUY 5 @ 100'],
  ]);
  const { holdings } = await get(page, 'portfolio');
  const mix = await get(page, 'mix');
  const cash = mix.classes.find((c: { key: string }) => c.key === 'cash').share;
  expect(cash).toBeGreaterThan(0);
  const sum = holdings.reduce((s: number, h: { share: number }) => s + h.share, cash);
  expect(sum).toBeCloseTo(1, 3);
  const fund = holdings.find((h: { symbol: string }) => h.symbol === 'VWCE.DE');
  expect(fund.share).toBeCloseTo(mix.classes.find((c: { key: string }) => c.key === 'fund').share, 2);
  const share = fund.share.toLocaleString('pl-PL', { style: 'percent', minimumFractionDigits: 1 });
  await page.goto('/investments/assets');
  await expect(page.getByRole('row', { name: /VWCE/ })).toContainText(share.replace(/\s/g, ''));
  await page.goto(`/investments/assets/${fund.instrumentId}`);
  await expect(page.locator('main')).toContainText(share.replace(/\s/g, ''));
});

test('results show all years beside one another; many years are a list in Costs', async ({ page }) => {
  await load(
    page,
    [2020, 2021, 2022, 2023, 2024, 2025].flatMap((y) => [
      ['Stock purchase', 'CDR.PL', `${y}-02-03T10:00:00`, -100, 'OPEN BUY 1 @ 100'],
      ['Commission', 'CDR.PL', `${y}-02-03T10:00:01`, -3, 'commission'],
    ]) as Parameters<typeof xtbFile>[0],
  );
  await page.goto('/investments/results');
  const card = page.getByTestId('months');
  const year = card.getByLabel('Rok', { exact: true });
  await year.selectOption('Lata');
  await expect(page).toHaveURL(/year=all/);
  await expect(card.getByRole('heading', { name: 'Rok po roku' })).toBeVisible();
  await expect(card.getByRole('row', { name: /^2021/ })).toBeVisible();
  await year.selectOption('2021');
  await expect(card.getByRole('heading', { name: 'Miesiąc po miesiącu 2021' })).toBeVisible();
  await expect(card.getByRole('row')).toHaveCount(0);
  await page.goto('/investments/costs');
  await page.getByLabel('Rok', { exact: true }).selectOption('2022');
  await expect(page).toHaveURL(/year=2022/);
});

test('a kind of account is named once, and the source of an operation is in its details', async ({
  page,
}) => {
  const accountId = await load(page, [['Deposit', null, '2024-01-02T08:00:00', 500, 'Blik']], 'ike');
  await page.request.patch(`/api/investments/accounts/${accountId}`, { data: { name: 'Emerytura' } });
  await page.request.post('/api/investments/operations', {
    data: { accountId, items: [{ type: 'interest', date: '2024-02-05', amount: 5 }] },
  });
  await page.goto('/investments/accounts');
  await expect(page.locator('app-account-groups').getByText('IKE', { exact: true })).toHaveCount(1);
  await page.goto('/investments/operations');
  await expect(page.getByText(/ręcznie/)).toHaveCount(0);
  await page.getByRole('button', { name: /^Odsetki/ }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByText(/ręcznie/)).toBeVisible();
  // Interest without tax says nothing about tax.
  await expect(panel.getByText('Pobrany podatek')).toHaveCount(0);
  await expect(panel.getByText('Po podatku')).toHaveCount(0);
});

test('a dividend with tax in another currency names each amount apart', async ({ page }) => {
  await load(page, [
    ['Stock purchase', 'AAPL.US', '2024-01-03T10:00:00', -400, 'OPEN BUY 1 @ 100'],
    ['Dividend', 'AAPL.US', '2024-02-10T10:00:00', 8, 'AAPL.US USD 2.0000/ SHR'],
    ['Withholding tax', 'AAPL.US', '2024-02-10T10:00:00', -1.2, 'AAPL.US USD WHT 15%'],
  ]);
  const { items } = await get(page, 'operations?type=dividend&money=original');
  await page.addInitScript(() => localStorage.setItem('openfiorino.investments.currency', 'USD'));
  await page.goto(`/investments/operations?operation=${items[0].id}`);
  const panel = page.getByRole('dialog');
  await expect(panel.getByText('Pobrany podatek', { exact: true })).toHaveCount(1);
  await expect(panel.getByText('Po podatku', { exact: true })).toHaveCount(1);
  const names = await panel.locator('dt').allInnerTexts();
  const stems = names.map((n) => n.trim().slice(0, -1));
  expect(new Set(stems).size).toBe(names.length);
});

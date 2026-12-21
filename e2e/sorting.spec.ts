import { expect, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, upload, uploadBank, xtbFile } from './helpers';

const LISTS = {
  'investments/operations': [
    'time',
    'amount',
    'symbol',
    'name',
    'quantity',
    'price',
    'account',
    'result',
    'pct',
  ],
  'investments/income': ['time', 'gross', 'name', 'kind', 'tax', 'rate'],
  'bank/transactions': ['date', 'amount', 'pln', 'name', 'account', 'category'],
  imports: ['createdAt', 'filename', 'from', 'new', 'dup'],
  'mail/messages': ['received', 'sender', 'status'],
};

async function seed(page: Page) {
  await signUp(page);
  await upload(
    page.request,
    xtbFile([
      ['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100'],
      ['Stock purchase', 'BBB.US', '2024-02-02T10:00:00', -4000, 'OPEN BUY 10 @ 100'],
      ['Stock purchase', 'CCC.PL', '2024-03-04T10:00:00', -900, 'OPEN BUY 9 @ 100'],
      ['Stock sale', 'CCC.PL', '2024-06-03T10:00:00', 450, 'CLOSE BUY 4 @ 112.50'],
      ['Dividend', 'AAA.PL', '2024-05-06T10:00:00', 7, 'AAA.PL PLN 7'],
    ]),
  );
  // More than one page of transactions, the largest expense far from the newest.
  await uploadBank(
    page.request,
    mbankFile(
      Array.from({ length: 60 }, (_, i): [string, string, string, number] => [
        `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
        `Sklep ${i}`,
        '',
        i === 3 ? -999 : -10 - i / 10,
      ]),
    ),
  );
}

test('every list sorts by each of its columns, both ways and over all pages', async ({ page }) => {
  await seed(page);
  for (const [url, keys] of Object.entries(LISTS))
    for (const sort of keys.flatMap((k) => [k, `-${k}`])) {
      const r = await page.request.get(`/api/${url}`, { params: { sort, pageSize: 2 } });
      expect(r.status(), `${url}?sort=${sort}`).toBe(200);
    }
  const first = async (url: string, sort: string) =>
    (await (await page.request.get(`/api/${url}`, { params: { sort, pageSize: 1 } })).json()).items[0];
  expect(await first('bank/transactions', 'amount')).toMatchObject({ amount: -999 });
  const best = await first('investments/operations', '-result');
  const { items } = await (await page.request.get('/api/investments/operations?pageSize=50')).json();
  const results = items.flatMap((o: { outcome: { result: number } | null }) =>
    o.outcome ? [o.outcome.result] : [],
  );
  expect(best.outcome.result).toBe(Math.max(...results));
});

test('a heading sorts its table and turns it round, the address remembers the assets', async ({ page }) => {
  await seed(page);
  await page.goto('/investments/assets');
  const names = page.locator('ui-table tbody th .open');
  await expect(names).toHaveCount(3);
  const heading = (name: string) => page.getByRole('columnheader', { name, exact: true });
  await expect(heading('Wartość')).toHaveAttribute('aria-sort', 'descending');
  await heading('Walor').getByRole('button').click();
  await expect(heading('Walor')).toHaveAttribute('aria-sort', 'ascending');
  await expect(names).toHaveText([/AAA/, /BBB/, /CCC/]);
  await heading('Walor').getByRole('button').click();
  await expect(names).toHaveText([/CCC/, /BBB/, /AAA/]);
  await expect(page).toHaveURL(/order=-name/);
  await page.reload();
  await expect(names).toHaveText([/CCC/, /BBB/, /AAA/]);
});

test('sorting a long list starts from its first page @phone', async ({ page }) => {
  await seed(page);
  await page.goto('/transactions');
  const rows = page.locator('ui-table tbody tr:not(.day)');
  await expect(rows).toHaveCount(50);
  await page.getByRole('button', { name: 'Następna strona' }).click();
  await expect(rows).toHaveCount(10);
  const amount = page.getByRole('columnheader', { name: 'Kwota' }).getByRole('button');
  await amount.click();
  await expect(rows).toHaveCount(50);
  await expect(rows.first()).not.toContainText('Sklep 3');
  await amount.click();
  await expect(rows.first()).toContainText('Sklep 3');
  await noSidewaysScroll(page);
});

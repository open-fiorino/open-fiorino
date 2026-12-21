import { expect, type Locator, type Page, test } from '@playwright/test';
import { mbankFile, signUp, uploadBank } from './helpers';

const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);

/** Presses the middle of a row or a card, where no word of a link stands. */
async function press(page: Page, row: Locator) {
  await row.scrollIntoViewIfNeeded();
  const b = (await row.boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
}

async function home(page: Page) {
  await signUp(page);
  const r = page.request;
  await uploadBank(
    r,
    mbankFile([
      ['2026-12-05', 'Pralnia Przykład', '', -30],
      ['2026-12-05', 'BIEDRONKA', '', -50],
      ['2026-11-20', 'Kwiaciarnia', '', -80],
    ]),
  );
  await r.post('/api/bank/accounts', { data: { name: 'Gotówka w domu' } });
  await r.post('/api/bills', { data: { name: 'Czynsz', amount: 780, cycle: 'monthly', anchor: soon } });
  const loan = await (
    await r.post('/api/loans', {
      data: { name: 'Auto', amount: 40_000, firstDue: '2025-01-05', months: 60, rate: 9, kind: 'equal' },
    })
  ).json();
  return loan.id as number;
}

test('a press in the middle of a row opens its thing @phone', async ({ page }) => {
  const loan = await home(page);
  const dialog = page.getByRole('dialog');
  await page.goto('/transactions');
  await press(page, page.getByRole('row', { name: /Pralnia/ }));
  await expect(dialog).toContainText('Pralnia Przykład');

  await page.goto('/transactions/accounts');
  await press(page, page.getByRole('row', { name: /Gotówka/ }));
  await expect(dialog.getByRole('heading', { name: 'Gotówka w domu' })).toBeVisible();
  await expect(dialog.getByLabel('Saldo')).toBeVisible();

  await page.goto('/bills/regular');
  await press(page, page.getByRole('row', { name: /Czynsz/ }));
  await expect(dialog.getByRole('heading', { name: 'Czynsz' })).toBeVisible();
  await page.goto('/bills?view=list');
  await press(page, page.getByRole('listitem').filter({ hasText: 'Czynsz' }));
  await expect(dialog.getByRole('heading', { name: 'Czynsz' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Zamknij' }).click();
  await expect(page).toHaveURL(/\/bills\/regular$/);

  await page.goto('/loans');
  await press(page, page.locator('ui-card').filter({ hasText: 'Auto' }));
  await expect(page).toHaveURL(new RegExp(`/loans/${loan}$`));
  await page.goto(`/loans/${loan}?view=schedule`);
  const year = page.getByRole('row', { name: /^2026/ });
  await press(page, year);
  await expect(year.getByRole('button', { name: '2026' })).toHaveAttribute('aria-expanded', 'true');

  await page.request.put('/api/layout/dashboard', { data: { order: ['recent'], hidden: [] } });
  await page.goto('/dashboard');
  await press(page, page.getByTestId('recent').getByRole('listitem').filter({ hasText: 'Kwiaciarnia' }));
  await expect(page).toHaveURL(/\/transactions\?.*Kwiaciarnia/);
});

test('days head the list in the order of days only, also on the next page', async ({ page }) => {
  await signUp(page);
  await uploadBank(
    page.request,
    mbankFile(
      Array.from({ length: 60 }, (_, i) => [
        `2026-${i < 30 ? '12' : '11'}-${i % 2 ? '05' : '04'}`,
        `Sklep ${i}`,
        '',
        -i - 1,
      ]),
    ),
  );
  await page.goto('/transactions');
  const days = page.locator('tr.day');
  await expect(days).toHaveText([/5 grudnia/, /4 grudnia/, /5 listopada/, /4 listopada/]);
  await expect(page.getByRole('columnheader', { name: 'Konto' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Następna strona' }).click();
  await expect(days).toHaveText([/4 listopada/]);
  await page.getByRole('button', { name: 'Kwota', exact: true }).click();
  await expect(days).toHaveCount(0);
  await expect(page.getByRole('row').nth(1)).toContainText(/\d{1,2}\s(gru|lis)\s2026/);
});

test('boxes show after "Wybierz" and go with it', async ({ page }) => {
  await home(page);
  await page.goto('/transactions');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Wybierz', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Zaznacz: Pralnia Przykład' }).check();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const bar = page.getByRole('region', { name: 'Zaznaczone transakcje' });
  await expect(bar).toContainText('Zaznaczone: 1');
  await page.getByRole('button', { name: 'Zakończ wybieranie' }).click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
});

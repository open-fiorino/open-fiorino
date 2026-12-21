import { expect, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';

const DECEMBER: Parameters<typeof mbankFile>[0] = [
  ['2026-12-11', 'Przelew BLIK na telefon', '', -150],
  ['2026-12-09', 'BIEDRONKA 1234 KRAKOW', '', -250.4],
  ['2026-12-04', 'PAYPAL *MODELARZ', '', -64.99],
  ['2026-12-01', 'Galeria Roma bilety', '', -120],
  ['2026-11-21', 'Galeria Roma bilety', '', -90],
  ['2026-11-05', 'PAYPAL *MODELARZ', '', -20],
];

async function setUp(page: import('@playwright/test').Page) {
  await signUp(page);
  expect((await uploadBank(page.request, mbankFile(DECEMBER))).ok()).toBe(true);
  const cats: { id: number; name: string }[] = await (await page.request.get('/api/bank/categories')).json();
  const cat = (n: string) => cats.find((c) => c.name === n)!.id;
  const old = await (await page.request.get('/api/bank/transactions?to=2026-11-30')).json();
  await page.request.post('/api/bank/transactions/assign', {
    data: {
      items: old.items.map((t: { id: number }) => ({ id: t.id, categoryId: cat('Rozrywka i podróże') })),
    },
  });
  return cat;
}

test('selected transactions get a category, a tag and are removed, all by keyboard @phone', async ({
  page,
}) => {
  await setUp(page);
  await page.goto('/transactions?from=2026-12-01');
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  const choose = page.getByRole('button', { name: 'Wybierz', exact: true });
  await expect(choose).toBeVisible();
  await choose.focus();
  await page.keyboard.press('Enter');
  const blik = page.getByRole('checkbox', { name: 'Zaznacz: Przelew BLIK na telefon' });
  await blik.focus();
  await page.keyboard.press('Space');
  await page.getByRole('checkbox', { name: 'Zaznacz: PAYPAL *MODELARZ' }).first().focus();
  await page.keyboard.press('Space');
  const bar = page.getByRole('region', { name: 'Zaznaczone transakcje' });
  await expect(bar).toContainText('Zaznaczone: 2');
  await noSidewaysScroll(page);

  await bar.getByLabel('Kategoria').focus();
  await bar.getByLabel('Kategoria').selectOption({ label: 'Zdrowie' });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Kategoria zmieniona w: 2 transakcje.')).toBeVisible();
  await expect(page.getByRole('row', { name: /BLIK/ })).toContainText('Zdrowie');

  await page.getByRole('checkbox', { name: 'Zaznacz wszystkie na tej stronie' }).focus();
  await page.keyboard.press('Space');
  await expect(bar).toContainText('Zaznaczone: 4');
  await bar.getByLabel('Tag').focus();
  await page.keyboard.type('święta');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Tag „święta” dodany do: 4 transakcje.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Galeria Roma/ }).first()).toContainText('święta');

  await page.getByRole('checkbox', { name: 'Zaznacz: Przelew BLIK na telefon' }).focus();
  await page.keyboard.press('Space');
  await bar.getByRole('button', { name: 'Usuń zaznaczone' }).focus();
  await page.keyboard.press('Enter');
  await bar.getByRole('button', { name: /Usuń na pewno/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Usunięte: 1 transakcję.')).toBeVisible();
  await expect(page.getByRole('row', { name: /BLIK/ })).toHaveCount(0);
});

test('a split in the side panel adds up to the amount and the envelopes count its parts', async ({
  page,
}) => {
  await setUp(page);
  for (const name of ['Jedzenie', 'Dzieci i zwierzęta']) {
    await page.request.post('/api/envelopes', {
      data: { month: '2026-12', name, amount: 500 },
    });
  }
  await page.goto('/transactions');
  await page.getByRole('button', { name: 'Szczegóły: BIEDRONKA 1234 KRAKOW' }).click();
  const panel = page.getByRole('dialog', { name: 'Transakcja' });
  await panel.getByRole('button', { name: 'Podziel' }).click();
  await panel.getByLabel('Kwota części 1').fill('200');
  await panel.getByLabel('Kategoria części 2').selectOption({ label: 'Dzieci i zwierzęta' });
  await expect(panel.getByText('Zostało do podziału: 50,40 zł')).toBeVisible();
  await panel.getByLabel('Kwota części 2').fill('60');
  await expect(panel.getByText('Za dużo o 9,60 zł')).toBeVisible();
  await panel.getByRole('button', { name: 'Zapisz' }).click();
  await expect(panel.getByText(/Części muszą dać razem 250,40/)).toBeVisible();
  await panel.getByLabel('Kwota części 2').fill('50.4');
  await expect(panel.getByText('Rozdzielono całe 250,40 zł')).toBeVisible();
  await panel.getByLabel('Notatka').fill('Zakupy na urodziny');
  await panel.getByLabel('Tagi').fill('urodziny');
  await panel.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Zapisane.')).toBeVisible();
  const row = page.getByRole('row', { name: /BIEDRONKA/ });
  await expect(row).toContainText('Podział: Jedzenie, Dzieci i zwierzęta');
  await expect(row).toContainText('urodziny');
  await expect(row).toContainText('Zakupy na urodziny');

  const month = await (await page.request.get('/api/envelopes?month=2026-12')).json();
  const spent = (n: string) => month.envelopes.find((e: { name: string }) => e.name === n).spent;
  expect([spent('Jedzenie'), spent('Dzieci i zwierzęta')]).toEqual([200, 50.4]);
});

test('proposals from similar transactions are taken all at once and taken back', async ({ page }) => {
  await setUp(page);
  await page.goto('/transactions');
  await expect(page.getByRole('heading', { name: '3 transakcje bez kategorii' })).toBeVisible();
  await page.getByRole('button', { name: 'Przyjmij Rozrywka i podróże: Galeria Roma bilety' }).click();
  await expect(page.getByRole('heading', { name: '2 transakcje bez kategorii' })).toBeVisible();
  await page.getByRole('button', { name: 'Przyjmij wszystkie (1)' }).click();
  await expect(page.getByText('Przypisano 1 transakcję.')).toBeVisible();
  await expect(page.getByRole('row', { name: /PAYPAL/ }).first()).toContainText('Rozrywka i podróże');
  await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
  await expect(page.getByRole('row', { name: /PAYPAL/ }).first()).toContainText('Bez kategorii');
  await page.getByRole('combobox', { name: 'Wybierz kategorię: Przelew BLIK na telefon' }).selectOption({
    label: 'Zdrowie',
  });
  await expect(page.getByRole('row', { name: /BLIK/ })).toContainText('Zdrowie');
  await page.getByRole('button', { name: 'Cofnij kategorię: Przelew BLIK na telefon' }).click();
  await expect(page.getByRole('row', { name: /BLIK/ })).toContainText('Bez kategorii');
});

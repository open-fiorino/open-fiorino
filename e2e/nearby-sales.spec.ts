import { expect, type Page, test } from '@playwright/test';
import { signUp } from './helpers';

// The invented register (FAKE_PRICES=1) answers by the place: plenty of sales in the middle of Poland, three in the
// far east, and no answer in the far west.
const MIDDLE = '52.2297, 21.0122';
const EAST = '53.1325, 23.5';
const WEST = '53.4285° N, 14.5528° E';
const today = new Date().toLocaleDateString('sv-SE');

async function openHint(page: Page) {
  await page.goto('/things/new');
  await page.getByLabel('Nazwa').fill('Mieszkanie');
  await page.getByLabel('Dzień zakupu').fill('2019-03-01');
  await page.getByLabel('Cena zakupu').fill('400000');
  await page.getByRole('button', { name: 'Sprawdź ceny w okolicy' }).click();
  return page.getByRole('dialog', { name: 'Za ile sprzedano mieszkania w okolicy' });
}

async function ask(dialog: ReturnType<Page['getByRole']>, place: string, area: string) {
  await dialog.getByLabel('Miejsce mieszkania').fill(place);
  await dialog.getByLabel('Powierzchnia mieszkania').fill(area);
  await dialog.getByRole('button', { name: 'Sprawdź ceny' }).click();
}

test('the prices of flats nearby fill today’s value, and saving stays with the person @phone', async ({
  page,
}) => {
  await signUp(page);
  const dialog = await openHint(page);
  await ask(dialog, MIDDLE, '55');
  await expect(dialog.getByText('Zaznacz zgodę na wysłanie przybliżonego miejsca')).toBeVisible();

  await dialog.getByText(/Zgoda na wysłanie do Geoportalu/).click();
  await dialog.getByRole('button', { name: 'Sprawdź ceny' }).click();
  await expect(dialog.getByText('Środkowa cena')).toBeVisible();
  await expect(dialog.getByText(/za m²$/).first()).toBeVisible();
  await expect(dialog.getByText(/^\d+, kwadrat 1 km$/)).toBeVisible();
  await expect(
    dialog.getByText(/Źródło: Rejestr Cen Nieruchomości w Geoportalu \(GUGiK\), odpowiedź z/),
  ).toBeVisible();
  const value = await dialog.locator('dd.total').last().innerText();
  const zloty = Number(value.replace(/\D/g, ''));
  expect(zloty % 1000).toBe(0);
  expect(zloty).toBeGreaterThan(400_000);

  await dialog.getByRole('button', { name: 'Użyj jako dzisiejszej wartości' }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('group', { name: 'Wartość 1' });
  await expect(row.getByLabel('Data')).toHaveValue(today);
  await expect(row.getByRole('textbox', { name: 'Wartość' })).toHaveValue(/\d/);
  expect((await (await page.request.get('/api/things')).json()).things).toEqual([]);

  await page.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page).toHaveURL(/\/things$/);
  const [home] = (await (await page.request.get('/api/things')).json()).things;
  expect(home.full.values).toEqual([{ date: today, value: zloty }]);
});

test('too few sales nearby give no hint, and a register that does not answer says so @phone', async ({
  page,
}) => {
  await signUp(page);
  const dialog = await openHint(page);
  await dialog.getByText(/Zgoda na wysłanie do Geoportalu/).click();
  await ask(dialog, EAST, '40');
  await expect(
    dialog.getByText(
      'Za mało podobnych sprzedaży z dwóch lat w kwadracie 2 km: 3. Do podpowiedzi potrzeba co najmniej 10.',
    ),
  ).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Użyj jako dzisiejszej wartości' })).toHaveCount(0);

  await ask(dialog, WEST, '40');
  await expect(
    dialog.getByText('Rejestr cen nie odpowiada. Spróbuj za chwilę albo wpisz wartość samodzielnie.'),
  ).toBeVisible();
  await expect(dialog.getByText('Środkowa cena')).toHaveCount(0);

  await ask(dialog, 'Marszałkowska 1', '40');
  await expect(
    dialog.getByText('Wklej dwie liczby z mapy, na przykład 52.2297, 21.0122.').first(),
  ).toBeVisible();
});

test('the hint is only for homes', async ({ page }) => {
  await signUp(page);
  await page.goto('/things/new');
  await expect(page.getByRole('button', { name: 'Sprawdź ceny w okolicy' })).toBeVisible();
  await page.getByRole('button', { name: 'Samochód', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sprawdź ceny w okolicy' })).toHaveCount(0);
});

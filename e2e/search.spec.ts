import { expect, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, upload, uploadBank, xtbFile } from './helpers';

const month = new Date().toISOString().slice(0, 7);

/** Ctrl+K on a computer; on a phone the entry in "More". */
async function openSearch(page: Page) {
  await page.locator('app-shell main').waitFor({ state: 'attached' });
  const more = page.getByRole('navigation', { name: 'Nawigacja' }).getByRole('button', { name: 'Więcej' });
  if (await more.isVisible()) {
    await more.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Szukaj albo zapytaj' }).click();
  } else {
    await page.keyboard.press('Control+k');
  }
  const box = page.getByRole('combobox', { name: /Ekran, transakcja/ });
  await expect(box).toBeFocused();
  return box;
}

async function seed(page: Page) {
  await signUp(page);
  await page.request.patch('/api/layout/features', {
    data: { saving: true, investing: true, loans: true, chat: true },
  });
  await uploadBank(
    page.request,
    mbankFile([
      [`${month}-02`, 'Kino Luna bilety', '', -42.5],
      [`${month}-01`, 'BIEDRONKA 1234', '', -80],
    ]),
  );
  await upload(
    page.request,
    xtbFile([['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']]),
  );
  await page.request.post('/api/envelopes', {
    data: { month, name: 'Kino i wyjścia', amount: 200 },
  });
  const loan = await page.request.post('/api/loans', {
    data: {
      name: 'Kredyt na mieszkanie',
      amount: 1000,
      firstDue: '2024-01-15',
      months: 12,
      rate: 5,
      kind: 'equal',
    },
  });
  await page.request.post('/api/chat/consent');
  return (await loan.json()).id as number;
}

test('find a transaction, walk the results with the keyboard and open the filtered list @phone', async ({
  page,
}) => {
  await seed(page);
  await page.goto('/dashboard');
  const box = await openSearch(page);
  await box.fill('kino');

  const results = page.getByRole('listbox', { name: 'Wyniki wyszukiwania' });
  await expect(results.getByRole('group', { name: 'Transakcje' }).getByRole('option')).toHaveText([
    /Kino Luna bilety/,
  ]);
  await expect(results.getByRole('group', { name: 'Koperty' }).getByRole('option')).toHaveText([
    /Kino i wyjścia/,
  ]);
  const options = results.getByRole('option');
  await expect(options.last()).toHaveText(/Zapytaj: „kino”/);
  await expect(page.getByText('3 wyniki')).toBeAttached();
  await expect(options.first()).toHaveAttribute('aria-selected', 'true');
  await noSidewaysScroll(page);

  await box.press('ArrowDown');
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true');
  await expect(box).toHaveAttribute('aria-activedescendant', (await options.nth(1).getAttribute('id'))!);
  await box.press('ArrowUp');
  await box.press('Enter');

  await expect(page).toHaveURL(new RegExp(`/transactions\\?q=kino&from=${month}-02&to=${month}-02`));
  await expect(page.getByLabel('Szukaj transakcji')).toHaveValue('kino');
  await expect(page.getByRole('button', { name: 'Szczegóły: Kino Luna bilety' })).toBeVisible();
  await expect(page.getByText('BIEDRONKA 1234')).toHaveCount(0);
});

test('screens, instruments, envelopes and loans open on their own screens', async ({ page }) => {
  const loan = await seed(page);
  await page.goto('/dashboard');

  let box = await openSearch(page);
  await box.fill('oszczedz');
  await expect(page.getByRole('group', { name: 'Ekrany' }).getByRole('option')).toHaveText([
    'Metody oszczędzania',
  ]);
  await box.press('Enter');
  await expect(page).toHaveURL(/\/savings$/);

  box = await openSearch(page);
  await box.fill('AAA');
  await page.getByRole('group', { name: 'Spółki i fundusze' }).getByRole('option').first().click();
  await expect(page).toHaveURL(/\/investments\/assets\/\d+$/);

  box = await openSearch(page);
  await box.fill('wyjścia');
  await page.getByRole('option', { name: /Kino i wyjścia/ }).click();
  await expect(page).toHaveURL(/\/envelopes\?envelope=\d+/);
  await expect(page.getByRole('dialog', { name: 'Kino i wyjścia' })).toBeVisible();
  await page.keyboard.press('Escape');

  box = await openSearch(page);
  await box.fill('mieszkanie');
  await page.getByRole('option', { name: /Kredyt na mieszkanie/ }).click();
  await expect(page).toHaveURL(new RegExp(`/loans/${loan}$`));
});

test('the last result asks the chat, only while it is on', async ({ page }) => {
  await seed(page);
  await page.goto('/dashboard');
  let box = await openSearch(page);
  await box.fill('Ile wydaliśmy na kino?');
  const ask = page.getByRole('option').last();
  await expect(ask).toHaveText(/Zapytaj: „Ile wydaliśmy na kino\?”/);
  await ask.click();
  await expect(page).toHaveURL(/\/ask(\?thread=\d+)?$/);
  await expect(page.getByRole('article', { name: 'Odpowiedź Bilansu' })).toBeVisible();

  await page.request.patch('/api/layout/features', { data: { chat: false } });
  await page.goto('/dashboard');
  box = await openSearch(page);
  await box.fill('Ile wydaliśmy na kino?');
  await expect(page.getByRole('group', { name: 'Zapytaj Bilans' })).toHaveCount(0);
  await box.fill('zzzz');
  await expect(page.getByText('Nic nie pasuje do „zzzz”.')).toBeVisible();
  await box.press('Escape');
  await expect(box).toBeHidden();
});

test('a screen with a new name is found by the old one too @phone', async ({ page }) => {
  await signUp(page);
  for (const words of ['feedback', 'pomysły']) {
    await page.goto('/dashboard');
    const box = await openSearch(page);
    await box.fill(words);
    await page.getByRole('option', { name: /^Pomysły i błędy/ }).click();
    await expect(page).toHaveURL(/\/feedback$/);
    await expect(page.getByRole('heading', { name: 'Pomysły i błędy', level: 1 })).toBeVisible();
  }
});

import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './seeded';

const en = JSON.parse(readFileSync('apps/web/src/i18n/en.json', 'utf8')) as Record<string, string>;
const SHARE = /^(Udostępnij|Przygotowuję film…)$/;

/** Every share window of the seeded home: where it is and what opens it. */
const CARDS: [view: string, opener: string | RegExp, heading: string | RegExp][] = [
  ['/investments', 'Udostępnij wynik portfela', 'Udostępnij: mój portfel'],
  ['/investments/assets?view=mix', 'Udostępnij skład portfela', 'Udostępnij: skład portfela'],
  ['/investments/results', /^Udostępnij rok/, /^Udostępnij: mój rok/],
  ['/savings/jars', /^Udostępnij drogę do celu/, 'Udostępnij: mój cel'],
  ['/reports', 'Udostępnij zmianę majątku netto', 'Udostępnij: mój majątek netto'],
];

async function openCard(page: Page, opener: string | RegExp, heading: string | RegExp) {
  await page
    .getByRole('button', { name: opener, exact: typeof opener === 'string' })
    .filter({ visible: true })
    .first()
    .click();
  const dialog = page.getByRole('dialog', { name: heading });
  await expect(dialog.getByRole('img')).toBeVisible();
  return dialog;
}

async function purchase(page: Page) {
  const { items } = await (await page.request.get('/api/investments/operations?pageSize=50')).json();
  const buy = items.find((o: { symbol: string; type: string }) => o.symbol === 'AAA.PL' && o.type === 'buy');
  return buy.id as number;
}

const look = (dialog: Locator) => dialog.locator('summary', { hasText: 'Wygląd' });

const shareInSight = (dialog: Locator) =>
  expect(dialog.getByRole('button', { name: SHARE })).toBeInViewport({ ratio: 1 });

test('sharing a purchase hides the panel and closing it leads back to the operation @phone', async ({
  page,
}) => {
  await page.goto(`/investments/operations?operation=${await purchase(page)}`);
  const panel = page.getByRole('dialog', { name: /^Zakup/ });
  await panel.getByRole('button', { name: 'Udostępnij ten zakup' }).click();
  const sharing = page.getByRole('dialog', { name: 'Udostępnij: zakup akcji' });
  await expect(sharing.getByRole('img')).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect(panel).toBeHidden();

  await page.keyboard.press('Escape');
  await expect(sharing).toBeHidden();
  await expect(panel).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect(page).toHaveURL(/operation=\d+/);

  await panel.getByRole('button', { name: 'Udostępnij ten zakup' }).click();
  await sharing.getByRole('button', { name: 'Zamknij' }).click();
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Zamknij' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page).not.toHaveURL(/operation=/);
});

test('on a phone the share button of every card is in sight without scrolling', async ({ page, open }) => {
  // It opens every card in both looks; under a full run it takes close to the default 30 s.
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  const cards: [string, string | RegExp, string | RegExp][] = [
    ...CARDS,
    [
      `/investments/operations?operation=${await purchase(page)}`,
      'Udostępnij ten zakup',
      'Udostępnij: zakup akcji',
    ],
  ];
  for (const [view, opener, heading] of cards) {
    await open(view);
    const dialog = await openCard(page, opener, heading);
    await shareInSight(dialog);
    expect(await dialog.evaluate((d) => d.scrollTop)).toBe(0);
    const amounts = dialog.getByRole('button', { name: 'Kwoty' });
    if (await amounts.count()) {
      await amounts.click();
      await expect(dialog.getByText('Kwoty zobaczy każdy, kto zobaczy post.')).toBeVisible();
    }
    await look(dialog).click();
    await dialog.getByRole('button', { name: 'Relacja' }).click();
    await shareInSight(dialog);
    await dialog.getByRole('button', { name: 'Post' }).click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});

test('the look is remembered on the device, amounts are off again each time', async ({ page, open }) => {
  await open('/investments');
  let dialog = await openCard(page, 'Udostępnij wynik portfela', 'Udostępnij: mój portfel');
  await expect(dialog.getByRole('button', { name: 'Relacja' })).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Procenty' })).toBeVisible();
  await look(dialog).click();
  await dialog.getByRole('button', { name: 'Obraz' }).click();
  await dialog.getByRole('button', { name: 'Relacja' }).click();
  await dialog.getByRole('button', { name: 'Jasne' }).click();
  await dialog.getByRole('button', { name: 'Kwoty' }).click();
  await expect(dialog.getByRole('button', { name: 'Kwoty' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');

  for (const [view, opener, heading] of [CARDS[0]!, CARDS[2]!]) {
    await open(view);
    dialog = await openCard(page, opener, heading);
    await expect(dialog.getByRole('button', { name: 'Procenty' })).toHaveAttribute('aria-pressed', 'true');
    await expect(dialog.getByText('Kwoty zobaczy każdy, kto zobaczy post.')).toBeHidden();
    await look(dialog).click();
    for (const name of ['Obraz', 'Relacja', 'Jasne'])
      await expect(dialog.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
  }
});

test('a look picked in one share window shows in another on the same page', async ({ page }) => {
  const pressed = async (dialog: Locator, names: string[]) => {
    for (const name of names)
      await expect(dialog.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
  };
  await page.goto(`/investments?operation=${await purchase(page)}`);
  const panel = page.getByRole('dialog', { name: /^Zakup/ });
  await panel.getByRole('button', { name: 'Udostępnij ten zakup' }).click();
  let dialog = page.getByRole('dialog', { name: 'Udostępnij: zakup akcji' });
  await look(dialog).click();
  await dialog.getByRole('button', { name: 'Relacja' }).click();
  await dialog.getByRole('button', { name: 'Jasne' }).click();
  await page.keyboard.press('Escape');
  await panel.getByRole('button', { name: 'Zamknij' }).click();
  await expect(page.locator('dialog[open]')).toHaveCount(0);

  dialog = await openCard(page, 'Udostępnij wynik portfela', 'Udostępnij: mój portfel');
  await look(dialog).click();
  await pressed(dialog, ['Relacja', 'Jasne']);
  await dialog.getByRole('button', { name: 'Post' }).click();
  await page.keyboard.press('Escape');

  await page.goto(`/investments?operation=${await purchase(page)}`);
  await panel.getByRole('button', { name: 'Udostępnij ten zakup' }).click();
  dialog = page.getByRole('dialog', { name: 'Udostępnij: zakup akcji' });
  await look(dialog).click();
  await pressed(dialog, ['Post', 'Jasne']);
});

test('three currencies fit on the mix card as two and the rest, in both languages', async ({
  page,
  open,
}) => {
  await page.addInitScript(() => {
    const w = window as unknown as { drawn: { text: string; font: string; width: number }[] };
    w.drawn = [];
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text: string, x: number, y: number) {
      w.drawn.push({ text, font: this.font, width: this.measureText(text).width });
      return fill.call(this, text, x, y);
    };
  });
  await page.route('**/api/investments/mix/card*', async (route) => {
    const answer = await (await route.fetch()).json();
    const currencies = [
      { key: 'PLN', share: 0.47 },
      { key: 'EUR', share: 0.31 },
      { key: 'USD', share: 0.22 },
    ];
    await route.fulfill({ json: { ...answer, currencies } });
  });
  await open('/investments/assets?view=mix');
  const dialog = await openCard(page, 'Udostępnij skład portfela', 'Udostępnij: skład portfela');
  await dialog.getByRole('button', { name: 'Kopiuj jako tekst' }).click();
  await expect(dialog.getByText('Waluty: 47% PLN, 31% EUR, 22% inne')).toBeVisible();

  const line = (rest: string) => `47% PLN, 31% EUR, 22% ${rest}`;
  const drawn = () =>
    page.evaluate(
      () => (window as unknown as { drawn: { text: string; font: string; width: number }[] }).drawn,
    );
  await expect.poll(async () => (await drawn()).some((d) => d.text === line('inne'))).toBe(true);
  const polish = (await drawn()).find((d) => d.text === line('inne'))!;
  expect(polish.width).toBeLessThanOrEqual(440);
  expect((await drawn()).some((d) => d.text.startsWith('47% PLN') && d.text.endsWith('…'))).toBe(false);

  const english = line(en['investments.shareOtherCurrencies']);
  const smallest = polish.font.replace(/\d+px/, '28px');
  const width = await page.evaluate(
    ([text, font]) => {
      const x = document.createElement('canvas').getContext('2d')!;
      x.font = font!;
      return x.measureText(text!).width;
    },
    [english, smallest],
  );
  expect(width).toBeLessThanOrEqual(440);
});

test('a picture the browser cannot encode says so instead of leaving the button off', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.toBlob = function (done: BlobCallback) {
      done(null);
    };
  });
  await page.goto('/investments/assets?view=mix');
  const dialog = await openCard(page, 'Udostępnij skład portfela', 'Udostępnij: skład portfela');
  await expect(dialog.getByText('Nie udało się przygotować obrazu.', { exact: false })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Udostępnij', exact: true })).toBeDisabled();
});

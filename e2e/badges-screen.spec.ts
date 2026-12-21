import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { headerAction, importBrokerFile, joinHousehold, noSidewaysScroll, signUp, xtbFile } from './helpers';

const XTB = xtbFile([
  ['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
]);

async function withFile(page: Page) {
  await signUp(page);
  await page.goto('/import');
  await importBrokerFile(page, XTB);
  // The prices come after the file; results wait for them.
  await expect
    .poll(async () => {
      const p = await (await page.request.get('/api/investments/portfolio')).json();
      return p.holdings.length > 0 && !p.syncing;
    })
    .toBe(true);
}
const tile = (page: Page, name: string | RegExp) =>
  page.locator('app-badges-page li').getByRole('button', { name });

test('a file brings badges: a message on the dashboard, then the screen with details @phone', async ({
  page,
}) => {
  await withFile(page);
  await page.goto('/dashboard');
  const news = page.getByTestId('badge-news');
  await expect(news.getByRole('heading', { name: /^Masz już \d+ odznak/ })).toBeVisible();
  await expect(news.locator('ui-picture')).toHaveCount(3);
  await noSidewaysScroll(page);
  await news.getByRole('link', { name: 'Zobacz odznaki' }).click();

  await expect(page.getByRole('heading', { name: 'Odznaki', level: 1 })).toBeVisible();
  await expect(page.getByText(/Poziom \d, /)).toBeVisible();
  await expect(page.getByText(/Do poziomu .+ brakuje \d+/)).toBeVisible();
  const first = tile(page, /^Pierwsza inwestycja/);
  await expect(first).toContainText('2 sty 2020');
  // The ones to earn wait behind a button, so the screen of a phone stays short.
  await expect(tile(page, /^Pierwsza obligacja/)).toHaveCount(0);
  const { height } = page.viewportSize()!;
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(5 * height);
  await page
    .getByRole('button', { name: /^Pokaż do zdobycia/ })
    .first()
    .click();
  await expect(tile(page, /^Pierwsza obligacja/)).toContainText('Pierwszy zakup obligacji.');
  await expect(page.getByRole('button', { name: /^Sad/ })).toContainText('1 miesiąc z zakupem inwestycji');
  await expect(page.getByText('Prezent pod choinkę')).toHaveCount(0);
  await noSidewaysScroll(page);

  await first.click();
  const dialog = page.getByRole('dialog', { name: 'Pierwsza inwestycja' });
  await expect(dialog).toContainText('zdobyta 2 sty 2020');
  await expect(dialog).toContainText('Daje 25 punktów.');
  await expect(dialog).toContainText('Możesz ją pokazać w profilu publicznym.');
  await dialog.getByRole('button', { name: 'Narysuj jeszcze raz' }).click();
  await page.keyboard.press('Escape');
  await expect(first).toBeFocused();

  await tile(page, /^Konto maklerskie/).click();
  await expect(page.getByRole('dialog')).toContainText('Widzisz ją tylko Ty.');
  await page.keyboard.press('Escape');

  // The message was heard: it does not come back.
  await page.goto('/dashboard');
  await expect(page.locator('.cards > ui-card').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(news).toHaveCount(0);
});

test('filters by whose and who sees stay in the address, and signs are read out', async ({ page }) => {
  await withFile(page);
  await page.goto('/badges');
  const whose = page.getByRole('group', { name: 'Czyje' });
  await whose.getByRole('button', { name: 'Nasz dom' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/whose=home/);
  await page
    .getByRole('button', { name: /^Pokaż do zdobycia/ })
    .first()
    .click();
  await expect(page.getByTestId('own-badges')).toHaveCount(0);
  await expect(page.getByTestId('home-badges')).toBeVisible();
  await expect(tile(page, /^Poduszka bezpieczeństwa Odznaka domu Tylko dla domowników/)).toBeVisible();
  await page.getByRole('group', { name: 'Kto widzi' }).getByRole('button', { name: 'Do pokazania' }).click();
  await expect(tile(page, /Poduszka bezpieczeństwa/)).toHaveCount(0);
  await expect(tile(page, /^W planie wydatków Odznaka domu/)).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('own-badges')).toHaveCount(0);
  await whose.getByRole('button', { name: 'Moje' }).click();
  await expect(tile(page, /^Konto maklerskie/)).toHaveCount(0);
  await expect(tile(page, /^Pierwsza inwestycja/)).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

test('streaks are chosen and badges switched off in the settings of the screen @phone', async ({ page }) => {
  await withFile(page);
  await page.goto('/badges');
  await expect(page.getByRole('button', { name: /^Słońce/ })).toHaveCount(0);
  await (await headerAction(page, 'Ustawienia odznak')).click();
  const dialog = page.getByRole('dialog', { name: 'Ustawienia odznak' });
  await dialog.getByText('Słońce').click();
  await expect(page.locator('.streaks').getByRole('button', { name: /^Słońce/ })).toBeAttached();
  await dialog.getByRole('button', { name: 'Ukryj odznaki' }).click();
  await expect(page.getByRole('heading', { name: 'Odznaki są ukryte' })).toBeVisible();

  await page.goto('/dashboard');
  await expect(page.locator('.cards > ui-card').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('badge-news')).toHaveCount(0);
  await expect(page.locator('app-shell a[href="/badges"]')).toHaveCount(0);

  await page.goto('/badges');
  await page.getByRole('button', { name: 'Pokaż odznaki' }).click();
  await expect(page.locator('.streaks').getByRole('button', { name: /^Słońce/ })).toBeVisible();
});

test('switched off pillars take their badges along', async ({ page }) => {
  await withFile(page);
  await page.request.patch('/api/layout/features', { data: { loans: false } });
  await page.goto('/badges');
  await expect(tile(page, /Pierwsza inwestycja/)).toBeVisible();
  await page
    .getByRole('button', { name: /^Pokaż do zdobycia/ })
    .first()
    .click();
  await expect(page.getByText('Bez długów')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Most/ })).toHaveCount(0);
});

test('names of badges are never broken inside a word, also on the narrowest phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/badges');
  await page
    .getByRole('button', { name: /^Pokaż do zdobycia/ })
    .first()
    .click();
  for (const width of [320, 360, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const names = page.locator('.badges .title');
    await expect(names.first()).toBeVisible();
    const broken = await names.evaluateAll((all) =>
      all.flatMap((e) => {
        const text = e.firstChild as Text;
        return [...text.data.matchAll(/\S+/g)].flatMap((word) => {
          const r = document.createRange();
          r.setStart(text, word.index);
          r.setEnd(text, word.index + word[0].length);
          // Up to the middle of the gap between two badges.
          const room = e.closest('li')!.clientWidth + 8;
          return r.getClientRects().length > 1 || r.getBoundingClientRect().width > room ? [word[0]] : [];
        });
      }),
    );
    expect(broken, `${width}`).toEqual([]);
    await noSidewaysScroll(page);
  }
});

test('a child sees the badge for a jar of their own, the adults do not', async ({ browser, page }) => {
  await signUp(page);
  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  const kid = await browser.newPage();
  await signUp(kid);
  await joinHousehold(kid, householdId, 'child');
  await kid.goto('/badges');
  await kid
    .getByRole('button', { name: /^Pokaż do zdobycia/ })
    .first()
    .click();
  await expect(tile(kid, /^Pierwsza skarbonka dziecka/)).toBeVisible();
  await page.goto('/badges');
  await page
    .getByRole('button', { name: /^Pokaż do zdobycia/ })
    .first()
    .click();
  await expect(tile(page, /^Pierwszy krok/)).toBeVisible();
  await expect(tile(page, /^Pierwsza skarbonka dziecka/)).toHaveCount(0);
  await kid.close();
});

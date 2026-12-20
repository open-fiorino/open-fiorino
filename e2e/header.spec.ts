import { expect, type Page, test } from '@playwright/test';
import { contrasts } from './contrast.helpers';
import { headerAction, loanView, noSidewaysScroll, signUp, viewLink } from './helpers';
import { seed, VIEWS } from './seed';

const BAND = 'app-header header';
const WORDS = 'h1, .path a, .path span, [appMain], [appMore].alone, .round, .strip a';
const addLoan = async (page: Page, name = 'Mieszkanie') => {
  const r = await page.request.post('/api/loans', {
    data: { name, amount: 420000, firstDue: '2024-03-15', months: 300, rate: 7, kind: 'equal' },
  });
  return (await r.json()).id as number;
};
const views = (page: Page) => page.getByRole('navigation', { name: /^Widoki: / });

test('every screen has one low header with its views under the title, at every width', async ({ page }) => {
  test.setTimeout(180_000);
  const found: string[] = [];
  // The start asks its questions on an empty page, without the menu and this header.
  const screens = [...VIEWS, ...(await seed(page))].filter((v) => v !== '/start');
  for (const url of screens) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    for (const width of [390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(50);
      found.push(
        ...(await page.evaluate(
          ([at, w]) => {
            const out: string[] = [];
            const bands = document.querySelectorAll('app-header header');
            if (bands.length !== 1 || document.querySelectorAll('h1').length !== 1)
              return [`${at} @${w}: ${bands.length} headers`];
            const band = bands[0]!.getBoundingClientRect();
            const title = document.querySelector('h1')!.getBoundingClientRect();
            const strip = bands[0]!.querySelector('.strip')?.getBoundingClientRect();
            const main = document.querySelector('main')!.getBoundingClientRect();
            if (Math.abs(band.left - main.left) > 1 || Math.abs(band.right - main.right) > 1)
              out.push('the band does not reach the edges');
            if (strip && strip.top < title.bottom) out.push('views beside the title');
            if (w >= 1280 && band.height > (strip ? 130 : 60)) out.push(`${band.height} px high`);
            return out.map((o) => `${at} @${w}: ${o}`);
          },
          [url, width] as const,
        )),
      );
    }
  }
  expect(found).toEqual([]);
});

test('words on the band are readable where they stand', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signUp(page);
  const long = await addLoan(page, 'Kredyt hipoteczny na mieszkanie w Krakowie 12');
  const found: string[] = [];
  for (const width of [360, 390, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    for (const url of ['/dashboard', '/transactions', '/household', `/loans/${long}`, '/settings/account']) {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      for (const f of await contrasts(browser, page, BAND, WORDS)) found.push(`${url} @${width}: ${f}`);
    }
  }
  expect(found).toEqual([]);
});

test('the path leads up, a long title takes two lines and four views scroll on a phone @phone', async ({
  page,
}) => {
  await signUp(page);
  const name = 'Kredyt hipoteczny na mieszkanie w Krakowie 12';
  expect(name).toHaveLength(45);
  const id = await addLoan(page, name);
  await page.goto(`/loans/${id}`);
  const title = page.getByRole('heading', { level: 1, name });
  await expect(title).toBeVisible();
  const phone = page.viewportSize()!.width < 500;
  const lines = await title.evaluate((e) => ({
    lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)),
    cut: e.scrollHeight > e.clientHeight + 2,
  }));
  expect(lines).toEqual({ lines: phone ? 2 : 1, cut: false });
  await noSidewaysScroll(page);

  const links = views(page).getByRole('link');
  await expect(links).toHaveCount(4);
  await expect(links.first()).toHaveAttribute('aria-current', 'page');
  const strip = views(page).locator('div');
  if (phone) {
    for (const box of await links.evaluateAll((all) => all.map((a) => a.getBoundingClientRect().height)))
      expect(box).toBeGreaterThanOrEqual(40);
    expect(await strip.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    await expect(strip).toHaveClass(/more-right/);
    // As a finger does it.
    await strip.evaluate((e) => e.scrollTo(e.scrollWidth, 0));
    await expect(strip).toHaveClass(/more-left/);
    await expect(strip).not.toHaveClass(/more-right/);
  }
  await links.first().focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  await expect(links.last()).toBeFocused();
  await expect(links.last()).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/view=terms$/);
  await expect(links.last()).toHaveAttribute('aria-current', 'page');
  await expect(links.first()).not.toHaveAttribute('aria-current', 'page');
  // Opened by its address the last view is in sight at once.
  await page.reload();
  await expect(links.last()).toBeInViewport({ ratio: 0.95 });
  await page.goBack();
  await expect(links.first()).toHaveAttribute('aria-current', 'page');

  const path = page.getByRole('navigation', { name: 'Gdzie jesteś' });
  await expect(path).toHaveText(/Zobowiązania\s*\/\s*Kredyty/);
  await path.getByRole('link', { name: 'Kredyty' }).click();
  await expect(page).toHaveURL(/\/loans$/);
  await expect(path).toHaveText('Zobowiązania');
});

test('the views stay at the top while the page scrolls, and nothing in focus hides under them @phone', async ({
  page,
}) => {
  await signUp(page);
  const id = await addLoan(page);
  await page.goto(`/loans/${id}?view=schedule`);
  await expect(page.getByRole('heading', { name: 'Harmonogram rok po roku' })).toBeVisible();
  await page.evaluate(() => scrollTo(0, 500));
  await expect(page.getByRole('heading', { level: 1 })).not.toBeInViewport();
  await expect(viewLink(page, 'Harmonogram')).toBeInViewport({ ratio: 1 });
  const strip = (await views(page).boundingBox())!;
  expect(strip.y).toBeGreaterThanOrEqual(0);
  expect(strip.y).toBeLessThan(14);

  const button = page.locator('main ui-card button').first();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await button.focus();
  await button.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  const box = (await button.boundingBox())!;
  const band = (await page.locator('app-header header').boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(band.y + band.height);
  await loanView(page, 'Przegląd');
  await expect(page).toHaveURL(new RegExp(`/loans/${id}$`));
});

test('other actions of a screen are in one menu, closed by Escape and by a choice @phone', async ({
  page,
}) => {
  await signUp(page);
  const id = await addLoan(page);
  await page.goto(`/loans/${id}`);
  const main = page.getByRole('button', { name: 'Nadpłata lub zmiana stopy' });
  await expect(main).toBeVisible();
  const more = page.getByRole('button', { name: 'Więcej działań' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: 'Edytuj' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Edytuj' })).toBeHidden();
  await expect(more).toBeFocused();
  await (await headerAction(page, 'Usuń kredyt')).click();
  await expect(page.getByRole('dialog', { name: 'Usunąć Mieszkanie?' })).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
});

test('with less transparency asked for in the system the glass is solid', async ({ page }) => {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  await signUp(page);
  await page.goto('/transactions');
  const look = (e: Element) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).backdropFilter];
  expect(await views(page).evaluate(look)).toEqual(['rgb(28, 30, 84)', 'none']);
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.locator('app-phone-menu .bar').evaluate(look)).toEqual(['rgb(255, 255, 255)', 'none']);
});

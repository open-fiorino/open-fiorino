import { expect, type Page, test } from '@playwright/test';
import { contrasts } from './contrast.helpers';
import { headerAction, loanView, noSidewaysScroll, signUp, viewLink } from './helpers';

const BAND = 'app-header header';
const WORDS = 'h1, .path a, .path span, [appMain], [appMore].alone, .round, .strip a';
const addLoan = async (page: Page, name = 'Mieszkanie') => {
  const r = await page.request.post('/api/loans', {
    data: { name, amount: 420000, firstDue: '2024-03-15', months: 300, rate: 7, kind: 'equal' },
  });
  return (await r.json()).id as number;
};
const views = (page: Page) => page.getByRole('navigation', { name: /^Widoki: / });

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

test('the path leads up, a long title takes two lines on a phone and one cut on a computer, and four views scroll @phone', async ({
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
  expect(lines).toEqual({ lines: phone ? 2 : 1, cut: !phone });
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
  // On a phone the title goes; on a computer the whole band stays.
  const phone = page.viewportSize()!.width < 961;
  const title = page.getByRole('heading', { level: 1 });
  if (phone) await expect(title).not.toBeInViewport();
  else await expect(title).toBeInViewport({ ratio: 1 });
  await expect(viewLink(page, 'Harmonogram')).toBeInViewport({ ratio: 1 });
  const strip = (await views(page).boundingBox())!;
  expect(strip.y).toBeGreaterThanOrEqual(0);
  expect(strip.y).toBeLessThan(phone ? 14 : 120);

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

test('the path has room above the title or stands beside it, and the invitation settings are an entry of the menu @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/transactions');
  const path = page.locator('app-header .path > :first-child');
  const gap = async () =>
    (await page.locator('app-header h1').boundingBox())!.y -
    (await path.evaluate((e) => {
      const text = document.createRange();
      text.selectNodeContents(e);
      return text.getBoundingClientRect().bottom;
    }));
  await expect(path).toBeVisible();
  // On a phone they share a line.
  if (page.viewportSize()!.width < 500) expect(await gap()).toBeLessThan(0);
  else expect(await gap()).toBeGreaterThanOrEqual(2);
  await page.goto('/badges');
  await expect(page.locator('app-header .strip')).toHaveCount(0);
  await page.goto('/badges/invitation');
  const entry = page.locator('a[href="/badges/invitation"][aria-current=page]');
  await expect(entry).toHaveCount(1);
  await expect(page.locator('a[href="/badges"][aria-current=page]')).toHaveCount(0);
});

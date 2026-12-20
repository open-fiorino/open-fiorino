import { expect, type Page, test } from '@playwright/test';
import { contrasts } from './contrast.helpers';
import { mbankFile, signUp, uploadBank } from './helpers';

test.use({ viewport: { width: 390, height: 844 } });

const dock = (page: Page) => page.getByRole('navigation', { name: 'Nawigacja', exact: true });
const filterOf = (page: Page) =>
  page.locator('app-phone-menu .bar').evaluate((e) => getComputedStyle(e).backdropFilter);

test('glass bends what is under it, with one map for a size and nothing against the policy', async ({
  page,
}) => {
  const refused: string[] = [];
  page.on('console', (m) => /Content Security Policy/i.test(m.text()) && refused.push(m.text()));
  await signUp(page);
  await page.goto('/transactions');
  await expect
    .poll(() => filterOf(page))
    .toMatch(/blur\(3px\) url\("?#glass-light-\d+-\d+"?\) saturate\(1\.8\)/);
  const maps = () =>
    page
      .locator('body > svg filter')
      .evaluateAll((all) => all.map((f) => f.id.replace(/-\d+-\d+$/, '')).sort());
  // The bar, the round button beside it, the strip of views, and one for both round buttons of the header.
  await expect.poll(maps).toEqual(['glass-dark', 'glass-dark', 'glass-light', 'glass-light']);
  await page.setViewportSize({ width: 430, height: 844 });
  await expect.poll(maps).toEqual(['glass-dark', 'glass-dark', 'glass-light', 'glass-light']);
  expect(refused).toEqual([]);
});

test('a browser that draws no bending gets the blur alone', async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1',
  });
  const page = await context.newPage();
  await signUp(page);
  await page.goto('/transactions');
  await expect(dock(page)).toBeVisible();
  expect(await filterOf(page)).toBe('blur(9px) saturate(1.85)');
  await expect(page.locator('body > svg filter')).toHaveCount(0);
  await context.close();
});

test('names in the bar are readable over the darkest content', async ({ page, browser }) => {
  await signUp(page);
  await page.goto('/transactions');
  await expect(dock(page)).toBeVisible();
  const cover = page.locator('main');
  await cover.evaluate((main) => {
    const dark = document.createElement('div');
    dark.id = 'dark';
    dark.style.cssText = 'position: fixed; inset: 40% 0 0; z-index: 2';
    main.append(dark);
  });
  // The button, the night of chart readouts, a deep gain and loss, and black text on white.
  for (const color of [
    '#17160f',
    '#1c1e54',
    '#1e7546',
    '#ba1d27',
    'repeating-linear-gradient(0deg, #061b31 0 3px, #fff 3px 14px)',
  ]) {
    await page.evaluate((c) => (document.getElementById('dark')!.style.background = c), color);
    expect(await contrasts(browser, page, 'app-phone-menu .dock', '.bar a'), color).toEqual([]);
  }
});

test('the last row of a long list and what has the focus clear the bar', async ({ page }) => {
  await signUp(page);
  await uploadBank(
    page.request,
    mbankFile(
      Array.from({ length: 60 }, (_, i) => [
        `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
        `ZAKUP ${i}`,
        '',
        -10 - i,
      ]),
    ),
  );
  await page.goto('/transactions');
  await expect(page.locator('ui-table tbody tr').first()).toBeVisible();
  const free = async () => (await dock(page).boundingBox())!.y;
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const last = page.locator('main ui-card').last();
  const end = (await last.boundingBox())!;
  expect(end.y + end.height).toBeLessThanOrEqual(await free());

  await page.evaluate(() => scrollTo(0, 0));
  for (let i = 0; i < 45; i++) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const e = document.activeElement!;
      const r = e.getBoundingClientRect();
      return { menu: !!e.closest('app-phone-menu, dialog'), bottom: r.bottom, name: e.textContent?.trim() };
    });
    if (!focused.menu) expect(focused.bottom, focused.name).toBeLessThanOrEqual((await free()) + 1);
  }
});

test('scrolling a long list stays smooth on a slowed-down phone', async ({ page }) => {
  await signUp(page);
  await uploadBank(
    page.request,
    mbankFile(
      Array.from({ length: 50 }, (_, i) => [
        `2026-11-${String((i % 28) + 1).padStart(2, '0')}`,
        `ZAKUP ${i}`,
        '',
        -10 - i,
      ]),
    ),
  );
  await page.goto('/transactions');
  await expect(page.locator('ui-table tbody tr').first()).toBeVisible();
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const middle = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        const times: number[] = [];
        let before = performance.now();
        const step = (now: number) => {
          times.push(now - before);
          before = now;
          scrollBy(0, 24);
          if (times.length < 90) requestAnimationFrame(step);
          else done(times.sort((a, b) => a - b)[Math.floor(times.length * 0.75)]!);
        };
        requestAnimationFrame(step);
      }),
  );
  // Three frames in four come at 30 a second or faster.
  expect(middle).toBeLessThan(34);
});

import { expect, type Page, test } from '@playwright/test';
import { signUp } from './helpers';

const NAME = 'OpenFiorino';

/** Every visible piece of the name on the page: on how many lines it stands and whether something cuts it. */
const pieces = (page: Page) =>
  page.evaluate((name) => {
    const found: { where: string; lines: number; cut: boolean }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.indexOf(name);
      const parent = node.parentElement!;
      if (at < 0 || !parent.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + name.length);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      const box = range.getBoundingClientRect();
      let cut = box.left < 0 || box.right > innerWidth + 0.5;
      for (let e: Element | null = parent; e && !cut; e = e.parentElement) {
        if (getComputedStyle(e).overflowX === 'visible') continue;
        const edge = e.getBoundingClientRect();
        cut = box.left < edge.left - 0.5 || box.right > edge.right + 0.5;
      }
      found.push({ where: parent.outerHTML.slice(0, 60), lines: rects.length, cut });
    }
    // The logo is named by its label; it is cut when the circle stands alone or the name runs out of the window.
    for (const logo of document.querySelectorAll(`ui-logo[aria-label="${name}"]`)) {
      if (!logo.checkVisibility()) continue;
      const word = logo.querySelector('svg.word')!;
      const box = word.getBoundingClientRect();
      const cut = !word.checkVisibility() || box.left < 0 || box.right > innerWidth + 0.5;
      found.push({ where: 'ui-logo', lines: 1, cut });
    }
    return found;
  }, NAME);

const whole = async (page: Page, path: string, at: number) => {
  await expect(async () => {
    const all = await pieces(page);
    expect(all.length, `${path} at ${at} px`).toBeGreaterThan(0);
    for (const p of all) expect(p, `${path} at ${at} px`).toMatchObject({ lines: 1, cut: false });
  }).toPass();
};

test('the page, the installed app, the band, the sign-in screen and the version line say OpenFiorino', async ({
  page,
}) => {
  await page.goto('/sign-in');
  await expect(page).toHaveTitle(new RegExp(` · ${NAME}$`));
  await expect(page.getByRole('img', { name: NAME })).toBeVisible();
  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: NAME, short_name: NAME });

  await signUp(page);
  await page.goto('/settings');
  await expect(page.getByRole('link', { name: new RegExp(`^${NAME}`) })).toBeVisible();
  await expect(page.locator('app-version-line')).toContainText(`${NAME} @ `);
  await expect(page).toHaveTitle(new RegExp(`${NAME}$`));
});

test('the name is neither cut nor wrapped on a wide screen, a narrow one and a phone', async ({ page }) => {
  for (const width of [1440, 1000, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.context().clearCookies();
    await page.goto('/sign-in');
    await expect(page.getByRole('img', { name: NAME })).toBeVisible();
    await whole(page, '/sign-in', width);
    await signUp(page);
    for (const path of ['/start', '/settings']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      if (path === '/settings') await expect(page.locator('app-version-line')).toContainText(NAME);
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      await whole(page, path, width);
    }
  }
});

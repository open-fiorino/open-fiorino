import { expect, type Page } from '@playwright/test';
import { noSidewaysScroll } from './helpers';
import { SCREENS } from './seed';
import { test as onSeeded } from './seeded';

/** The row under the band: where each view, picker and action stands, and whether its name shows. */
const row = (page: Page) =>
  page.evaluate(() => {
    const band = document.querySelector('app-header header')!;
    const under = document.querySelector('app-header .under')!;
    const acts = [...under.querySelectorAll<HTMLElement>('[appMain], [appMore]')]
      .filter((e) => e.checkVisibility())
      .map((e) => {
        const r = e.getBoundingClientRect();
        const word = e.querySelector('span')!.getBoundingClientRect();
        return {
          name: e.textContent!.trim(),
          main: e.hasAttribute('appMain'),
          top: Math.round(r.top),
          left: r.left,
          right: r.right,
          named: word.width > 1 && word.left >= r.left - 1 && word.right <= r.right + 1,
        };
      })
      .sort((a, b) => a.top - b.top || a.left - b.left);
    return {
      onBand: band.querySelectorAll('[appMain], [appMore], .strip, a[href]:not(.path a)').length,
      acts,
      height: under.getBoundingClientRect().height,
      empty: !under.querySelector('.strip, .pick > *, [appMain], [appMore]'),
    };
  });

for (const view of SCREENS.filter((v) => v !== '/start'))
  onSeeded(
    `${view}: the band holds only the title and every action shows its name`,
    async ({ page, open }) => {
      await open(view);
      for (const width of [1440, 1000, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(60);
        const at = `@${width}`;
        const r = await row(page);
        expect(r.onBand, at).toBe(0);
        expect(
          r.acts.filter((a) => !a.named).map((a) => a.name),
          at,
        ).toEqual([]);
        const main = r.acts.filter((a) => a.main);
        expect(main.length, at).toBeLessThanOrEqual(1);
        if (main.length) expect(r.acts.at(width < 961 ? 0 : -1)!.main, at).toBe(true);
        if (r.empty) expect(r.height, at).toBe(0);
      }
    },
  );

onSeeded('a screen with nothing for the row keeps no room for it', async ({ page, open }) => {
  await open('/settings/account');
  await expect(page.locator('app-header .under')).toBeHidden();
  const band = (await page.locator('app-header header').boundingBox())!;
  const first = (await page.locator('main ui-card').first().boundingBox())!;
  expect(first.y - (band.y + band.height)).toBeLessThanOrEqual(24);
});

onSeeded(
  'at 1000 px the actions of Assets go to a second row at the right, with nothing overlapping',
  async ({ page, open }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    await open('/investments/assets');
    const parts = await page.evaluate(() => {
      const box = (e: Element) => e.getBoundingClientRect().toJSON() as DOMRect;
      const under = document.querySelector('app-header .under')!;
      return {
        row: box(under),
        pick: box(under.querySelector('.pick')!),

        acts: [...under.querySelectorAll('[appMain], [appMore]')].map(box),
        pickers: [...under.querySelectorAll('.pick > *')].map(box),
      };
    });
    // Its views are in the menu on a computer.
    expect(await page.locator('app-header .strip').count()).toBe(0);
    const bottom = parts.pick.bottom;
    for (const a of parts.acts) expect(a.top).toBeGreaterThanOrEqual(bottom);
    expect(Math.max(...parts.acts.map((a) => a.right))).toBeCloseTo(parts.row.right, 0);
    const all = [...parts.pickers, ...parts.acts];
    all.forEach((p, i) =>
      all.slice(i + 1).forEach((q) => {
        const hit =
          p.left < q.right - 0.5 &&
          q.left < p.right - 0.5 &&
          p.top < q.bottom - 0.5 &&
          q.top < p.bottom - 0.5;
        expect(hit, `${JSON.stringify(p)} / ${JSON.stringify(q)}`).toBe(false);
      }),
    );
    await noSidewaysScroll(page);
  },
);

onSeeded('every view of a loan can be opened on a phone', async ({ page, open }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open('/loans/{loan}');
  const links = page.getByRole('navigation', { name: /^Widoki: / }).getByRole('link');
  await expect(links).toHaveCount(4);
  for (const name of ['Harmonogram', 'Kalkulatory', 'Umowa i zmiany', 'Przegląd']) {
    const link = links.filter({ hasText: name });
    await link.click();
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(link).toBeInViewport({ ratio: 0.95 });
  }
  await noSidewaysScroll(page);
});

for (const view of [
  '/envelopes',
  '/transactions',
  '/transactions/accounts',
  '/bills',
  '/loans',
  '/tax',
  '/badges',
])
  onSeeded(`the settings of ${view} open from the row`, async ({ page, open }) => {
    await open(view);
    await page
      .locator('app-header .acts')
      .getByRole('button', { name: /^Ustawienia/ })
      .click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

import { expect, type Page, test } from '@playwright/test';
import { cardLines } from './card-lines';
import { mbankFile, signUp, uploadBank } from './helpers';
import { SCREENS } from './seed';
import { test as onSeeded } from './seeded';

const lines = async (page: Page) => {
  const found: string[] = [];
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(80);
    found.push(...(await page.evaluate(cardLines)).map((f) => `@${width}: ${f}`));
  }
  return found;
};

for (const view of SCREENS)
  onSeeded(`${view}: everything in a card starts and ends at its lines`, async ({ page, open }) => {
    await open(view);
    expect(await lines(page)).toEqual([]);
  });

/** Where the title of each card that shares stands, against its top line and its share icon. */
const shareRows = (page: Page) =>
  page
    .locator('main ui-card:is(:has(> header > ui-share-button), :has(> ui-big-number > ui-share-button))')
    .evaluateAll((cards) =>
      cards.map((card) => {
        const top = card.getBoundingClientRect().top + parseFloat(getComputedStyle(card).paddingTop) + 1;
        const title = card.querySelector('h2')!.getBoundingClientRect();
        const share = card
          .querySelector(':is(header, ui-big-number) > ui-share-button')!
          .getBoundingClientRect();
        const middle = share.top + share.height / 2;
        return {
          title: card.querySelector('h2')!.textContent!.trim(),
          low: Math.round(title.top - top),
          beside: middle > title.top && middle < title.bottom,
        };
      }),
    );

for (const view of ['/investments', '/investments/results', '/reports'])
  onSeeded(
    `${view}: a title beside a switch and the share icon stands as high as any other @phone`,
    async ({ page, open }) => {
      await open(view);
      for (const width of [1360, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(80);
        const rows = await shareRows(page);
        expect(rows.length, `@${width}`).toBeGreaterThan(0);
        for (const r of rows) expect(r, `@${width}`).toMatchObject({ low: 0, beside: true });
      }
    },
  );

const ago = (months: number, day: number) => {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - months);
  d.setUTCDate(day);
  return d.toISOString().slice(0, 10);
};

/** The lines drawn inside the list of proposals, against where its rows stand. */
const proposalLines = (page: Page) =>
  page.locator('ui-card:has(app-bill-proposal)').evaluate((card) => {
    const rows = [...card.querySelectorAll('app-bill-proposal')].map((r) => r.getBoundingClientRect());
    const lines: number[] = [];
    for (const e of card.querySelectorAll('app-bill-proposal, app-bill-proposal *')) {
      const s = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      if (parseFloat(s.borderLeftWidth) > 0 || parseFloat(s.borderRightWidth) > 0) continue;
      for (const [side, at] of [
        ['Top', r.top],
        ['Bottom', r.bottom],
      ] as const)
        if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none' && r.width > 1)
          lines.push(at);
    }
    const between = lines.filter((y) => rows.some((r, i) => i > 0 && Math.abs(y - r.top) <= 1));
    return { count: lines.length, between: between.length };
  });

/** How far the words of the two buttons of each row stand apart, and where the last button ends against the padding. */
const buttons = (page: Page) =>
  page.locator('ui-card:has(app-bill-proposal)').evaluate((card) => {
    const words = (b: Element) => {
      const range = document.createRange();
      range.selectNodeContents(b);
      return range.getBoundingClientRect();
    };
    const apart = [...card.querySelectorAll('app-bill-proposal .acts')].map((acts) => {
      const [accept, reject] = [...acts.querySelectorAll('button')];
      return Math.abs(words(accept!).top - words(reject!).top);
    });
    const s = getComputedStyle(card);
    const padding =
      card.getBoundingClientRect().bottom - parseFloat(s.paddingBottom) - parseFloat(s.borderBottomWidth);
    const last = [...card.querySelectorAll('app-bill-proposal .acts button')].at(-1)!;
    const end = Math.max(...[...last.parentElement!.children].map((b) => b.getBoundingClientRect().bottom));
    return { apart, fromPadding: Math.abs(padding - end) };
  });

test('proposed payments have lines only between them and end at the padding of their card @phone', async ({
  page,
}) => {
  await signUp(page);
  const rows = ['NETFLIX.COM', 'SILOWNIA KARNET', 'KURS ANGIELSKI'].flatMap((name, i) =>
    [3, 2, 1].map((m) => [ago(m, 5 + i), name, '', -60 - i] as [string, string, string, number]),
  );
  expect((await uploadBank(page.request, mbankFile(rows))).ok()).toBe(true);
  await page.goto('/bills/regular');
  await expect(page.locator('app-bill-proposal')).toHaveCount(3);
  expect(await lines(page)).toEqual([]);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(80);
    expect(await proposalLines(page), `@${width}`).toEqual({ count: 2, between: 2 });
    const b = await buttons(page);
    for (const apart of b.apart) expect(apart, `@${width}`).toBeLessThanOrEqual(1);
    expect(b.fromPadding, `@${width}`).toBeLessThanOrEqual(4);
  }

  await page.setViewportSize({ width: 320, height: 900 });
  await page.waitForTimeout(80);
  const cut = await page
    .locator('app-bill-proposal .name')
    .evaluateAll((names) => names.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.textContent));
  expect(cut).toEqual([]);

  await page.setViewportSize({ width: 1280, height: 900 });
  for (const name of ['SILOWNIA KARNET', 'KURS ANGIELSKI']) {
    await page
      .locator('app-bill-proposal')
      .filter({ hasText: name })
      .getByRole('button', { name: 'Odrzuć' })
      .click();
    await expect(page.locator('app-bill-proposal').filter({ hasText: name })).toHaveCount(0);
  }
  await expect(page.locator('app-bill-proposal')).toHaveCount(1);
  expect(await proposalLines(page)).toEqual({ count: 0, between: 0 });
  expect((await buttons(page)).fromPadding).toBeLessThanOrEqual(4);
});

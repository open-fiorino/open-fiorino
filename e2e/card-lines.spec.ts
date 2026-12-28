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

test('proposed payments have lines only between them and end at the padding of their card', async ({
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
});

import { readFileSync } from 'node:fs';
import { expect, test as plain } from '@playwright/test';
import { flaws, focusFlaws, headerFlaws } from './flaws';
import { browserIn, polishIn } from './languages';
import { SCREENS } from './seed';
import { test } from './seeded';

/** Every screen in English: nothing cut or overlapping, and no Polish outside the data of the household. */

test.use({ homeLanguage: 'en' });

/** What the seeded household typed or got at its start: every string of the files that make them. */
const DATA = ['e2e/seed.ts', 'e2e/helpers.ts'].flatMap((file) =>
  [...readFileSync(file, 'utf8').matchAll(/'([^'\n]*)'|`([^`]*)`/g)].map((m) => m[1] ?? m[2]!),
);
const HOME = [...DATA, 'Nasz dom'];

for (const view of SCREENS) {
  test(`${view} in English holds at 1440 and 390 px and has no Polish text`, async ({ page, open }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(view);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    const text = await page.evaluate(() => `${document.title}\n${document.body.innerText}`);
    const found = polishIn(text, HOME).map((w) => `Polish: ${w}`);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(60);
      const all = [
        ...(await page.evaluate(flaws)),
        ...(view === '/start' ? [] : await page.evaluate(headerFlaws)),
        ...(width === 390 ? await page.evaluate(focusFlaws) : []),
      ];
      found.push(...all.map((f) => `@${width}: ${f}`));
    }
    expect(found).toEqual([]);
  });
}

test('every bank and broker on Import in English: its files and the window with steps have no Polish', async ({
  page,
  open,
}) => {
  const sources: { id: string }[] = await (await page.request.get('/api/imports/sources')).json();
  expect(sources.length).toBeGreaterThan(5);
  const found: string[] = [];
  const read = async (where: string) => {
    const text = await page.evaluate(() => document.body.innerText);
    found.push(...polishIn(text, HOME).map((w) => `${where}: ${w}`));
  };
  for (const { id } of sources) {
    await open(`/import?source=${id}`);
    const helps = page.locator('app-file-steps').getByRole('button', { name: /^How do I do it/ });
    await expect(helps.first()).toBeVisible();
    await read(id);
    for (let i = 0; i < (await helps.count()); i++) {
      await helps.nth(i).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('listitem').first()).toBeVisible();
      found.push(...polishIn(await dialog.innerText(), HOME).map((w) => `${id} steps: ${w}`));
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    }
  }
  expect(found).toEqual([]);
});

plain(
  'the sign-in screen in English holds at 1440 and 390 px and has no Polish text',
  async ({ browser, baseURL }) => {
    const context = await browserIn(browser, baseURL!, ['en-GB']);
    const page = await context.newPage();
    await page.goto('/sign-in');
    await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor();
    const found = polishIn(await page.evaluate(() => `${document.title}\n${document.body.innerText}`), []);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(60);
      found.push(...(await page.evaluate(flaws)).map((f) => `@${width}: ${f}`));
    }
    expect(found).toEqual([]);
    await context.close();
  },
);

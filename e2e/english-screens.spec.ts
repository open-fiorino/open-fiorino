import { readFileSync } from 'node:fs';
import { expect, test as plain } from '@playwright/test';
import { flaws, focusFlaws, headerFlaws } from './flaws';
import { browserIn, polishIn } from './languages';
import { SCREENS } from './seed';
import { test } from './seeded';

/** Every screen in English: nothing cut or overlapping, and no Polish outside the data of the household. */

test.use({ homeLanguage: 'en' });

/**
 * What the seeded household typed or got at its start, and what the stand-in for the chat model answers: every
 * string of the files that make them.
 */
const DATA = ['e2e/seed.ts', 'e2e/helpers.ts', 'apps/api/src/chat/fake-model.ts'].flatMap((file) =>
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

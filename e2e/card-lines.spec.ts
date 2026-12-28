import { expect } from '@playwright/test';
import { cardLines } from './card-lines';
import { SCREENS } from './seed';
import { test as onSeeded } from './seeded';

for (const view of SCREENS)
  onSeeded(`${view}: everything in a card starts and ends at its lines`, async ({ page, open }) => {
    await open(view);
    const found: string[] = [];
    for (const width of [1360, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(80);
      found.push(...(await page.evaluate(cardLines)).map((f) => `@${width}: ${f}`));
    }
    expect(found).toEqual([]);
  });

import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/** What a link sent in a messenger shows: one picture for each level of the crest and one without it. */
for (const level of [0, 1, 2, 3, 4, 5, 6]) {
  test(`the picture of a link, level ${level}`, async ({ page }) => {
    await page.route('**/api/auth/invite/*', (r) =>
      r.fulfill({ json: { email: 'b•••@e•••.com', role: 'viewer' } }),
    );
    await page.route('**/api/public/home-invites/*', (r) =>
      r.fulfill({ json: { name: 'B', ...(level && { crest: { level } }) } }),
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 900, height: 900 });
    let drawing = '<img src="/favicon.svg" width="220" height="220" />';
    if (level) {
      await page.goto('/invite/picture');
      // Large enough to stay sharp in the picture.
      await page.addStyleTag({ content: '.who ui-picture { width: 420px !important; }' });
      const canvas = page.locator('app-person-card canvas');
      await expect(canvas).toBeVisible();
      await page.waitForTimeout(500);
      drawing = `<img src="${await canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL())}" width="400" height="400" />`;
    } else await page.goto('/invite/picture');
    const neon = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--neon'),
    );
    await page.setViewportSize({ width: 1200, height: 630 });
    await page.evaluate(
      ([html, background]) => {
        document.body.innerHTML = `<div style="position:fixed;inset:0;display:grid;place-items:center;background:${background}">
          <div style="display:grid;place-items:center;width:500px;height:500px;border-radius:50%;background:#fff">${html}</div></div>`;
      },
      [drawing, neon],
    );
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
    writeFileSync(
      `apps/web/public/pictures/link-${level}.jpg`,
      await page.screenshot({ type: 'jpeg', quality: 82 }),
    );
  });
}

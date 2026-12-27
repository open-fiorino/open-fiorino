import { type Browser, expect, type Page } from '@playwright/test';

/** Words in `part` with a contrast below `least` (4.5:1, 3:1 for icons) against the pixels really drawn under them. */
export async function contrasts(
  browser: Browser,
  page: Page,
  part: string,
  words: string,
  least = 4.5,
): Promise<string[]> {
  const texts = await page.locator(part).evaluate(
    (band, words) =>
      [...band.querySelectorAll<HTMLElement>(words)]
        .filter((e) => e.checkVisibility())
        .map((e) => {
          // Where only the icon shows, the icon is what must stand out.
          const word = e.querySelector('span');
          const drawn =
            word && getComputedStyle(word).position !== 'absolute' ? word : (e.querySelector('svg') ?? e);
          const range = document.createRange();
          range.selectNodeContents(drawn);
          const inside = e.closest('.strip')?.getBoundingClientRect();
          const lines = drawn.matches('svg') ? [drawn.getBoundingClientRect()] : [...range.getClientRects()];
          const own = e.getBoundingClientRect();
          const rects = lines.map((r) => ({
            x: Math.max(r.x, inside ? inside.x + 6 : 0),
            y: r.y,
            // Words cut with an ellipsis are not drawn past their box.
            right: Math.min(r.right, inside ? inside.right - 6 : innerWidth, own.right),
            bottom: Math.min(r.bottom, own.bottom),
          }));
          const color = getComputedStyle(e)
            .color.match(/[\d.]+/g)!
            .map(Number);
          return { name: e.textContent!.trim(), rects, color };
        }),
    words,
  );
  const style = await page.addStyleTag({
    content: `${part} * { color: transparent !important; text-decoration: none !important; stroke: transparent !important; }`,
  });
  const image = (await page.screenshot({ scale: 'css' })).toString('base64');
  await style.evaluate((e) => (e as HTMLElement).remove());
  // Read in an empty page: the app's own policy lets no images in from data.
  const reader = await browser.newPage();
  const worst = await reader.evaluate(
    async ([png, list]) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
      canvas.drawImage(bitmap, 0, 0);
      const light = (c: ArrayLike<number>) => {
        const [r, g, b] = [c[0]!, c[1]!, c[2]!].map((v) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      return list.map((t) => {
        let low = 21;
        for (const r of t.rects) {
          const [w, h] = [Math.floor(r.right - r.x), Math.floor(r.bottom - r.y)];
          if (w < 1 || h < 1) continue;
          const { data } = canvas.getImageData(Math.ceil(r.x), Math.ceil(r.y), w, h);
          for (let i = 0; i < data.length; i += 4) {
            const [a, b] = [light(t.color), light(data.subarray(i, i + 3))];
            low = Math.min(low, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
          }
        }
        return { name: t.name, low };
      });
    },
    [image, texts] as const,
  );
  await reader.close();
  expect(worst.length).toBeGreaterThan(0);
  return worst.filter((w) => w.low < least).map((w) => `${w.name}: ${w.low.toFixed(2)}`);
}

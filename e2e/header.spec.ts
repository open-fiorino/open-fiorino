import { type Browser, expect, type Page, test } from '@playwright/test';
import { headerAction, loanView, noSidewaysScroll, signUp, viewLink } from './helpers';
import { seed, VIEWS } from './seed';

const addLoan = async (page: Page, name = 'Mieszkanie') => {
  const r = await page.request.post('/api/loans', {
    data: { name, amount: 420000, firstDue: '2024-03-15', months: 300, rate: 7, kind: 'equal' },
  });
  return (await r.json()).id as number;
};
const views = (page: Page) => page.getByRole('navigation', { name: /^Widoki: / });

/** The lowest contrast of the words on the band with the pixels really drawn under them. */
async function contrasts(browser: Browser, page: Page): Promise<string[]> {
  await page.evaluate(() => scrollTo(0, 0));
  const texts = await page.locator('app-header header').evaluate((band) =>
    [
      ...band.querySelectorAll<HTMLElement>(
        'h1, .path a, .path span, [appMain], .alone [appMore], .round, .strip a',
      ),
    ]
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
          right: Math.min(r.right, inside ? inside.right - 6 : innerWidth),
          bottom: Math.min(r.bottom, own.bottom),
        }));
        const color = getComputedStyle(e)
          .color.match(/[\d.]+/g)!
          .map(Number);
        return { name: e.textContent!.trim(), rects, color };
      }),
  );
  const style = await page.addStyleTag({
    content:
      'app-header header * { color: transparent !important; text-decoration: none !important; stroke: transparent !important; }',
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
  return worst.filter((w) => w.low < 4.5).map((w) => `${w.name}: ${w.low.toFixed(2)}`);
}

test('every screen has one low header with its views under the title, at every width', async ({ page }) => {
  test.setTimeout(180_000);
  const found: string[] = [];
  // The start asks its questions on an empty page, without the menu and this header.
  const screens = [...VIEWS, ...(await seed(page))].filter((v) => v !== '/start');
  for (const url of screens) {
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    for (const width of [390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(50);
      found.push(
        ...(await page.evaluate(
          ([at, w]) => {
            const out: string[] = [];
            const bands = document.querySelectorAll('app-header header');
            if (bands.length !== 1 || document.querySelectorAll('h1').length !== 1)
              return [`${at} @${w}: ${bands.length} headers`];
            const band = bands[0]!.getBoundingClientRect();
            const title = document.querySelector('h1')!.getBoundingClientRect();
            const strip = bands[0]!.querySelector('.strip')?.getBoundingClientRect();
            const main = document.querySelector('main')!.getBoundingClientRect();
            if (Math.abs(band.left - main.left) > 1 || Math.abs(band.right - main.right) > 1)
              out.push('the band does not reach the edges');
            if (strip && strip.top < title.bottom) out.push('views beside the title');
            if (w >= 1280 && band.height > (strip ? 130 : 60)) out.push(`${band.height} px high`);
            return out.map((o) => `${at} @${w}: ${o}`);
          },
          [url, width] as const,
        )),
      );
    }
  }
  expect(found).toEqual([]);
});

test('words on the band are readable where they stand', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await signUp(page);
  const long = await addLoan(page, 'Kredyt hipoteczny na mieszkanie w Krakowie 12');
  const found: string[] = [];
  for (const width of [360, 390, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    for (const url of ['/dashboard', '/transactions', '/limits', `/loans/${long}`, '/settings/account']) {
      await page.goto(url);
      await page.waitForLoadState('networkidle');
      for (const f of await contrasts(browser, page)) found.push(`${url} @${width}: ${f}`);
    }
  }
  expect(found).toEqual([]);
});

test('the path leads up, a long title takes two lines and four views scroll on a phone @phone', async ({
  page,
}) => {
  await signUp(page);
  const name = 'Kredyt hipoteczny na mieszkanie w Krakowie 12';
  expect(name).toHaveLength(45);
  const id = await addLoan(page, name);
  await page.goto(`/loans/${id}`);
  const title = page.getByRole('heading', { level: 1, name });
  await expect(title).toBeVisible();
  const phone = page.viewportSize()!.width < 500;
  const lines = await title.evaluate((e) => ({
    lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)),
    cut: e.scrollHeight > e.clientHeight + 2,
  }));
  expect(lines).toEqual({ lines: phone ? 2 : 1, cut: false });
  await noSidewaysScroll(page);

  const links = views(page).getByRole('link');
  await expect(links).toHaveCount(4);
  await expect(links.first()).toHaveAttribute('aria-current', 'page');
  const strip = views(page).locator('div');
  if (phone) {
    for (const box of await links.evaluateAll((all) => all.map((a) => a.getBoundingClientRect().height)))
      expect(box).toBeGreaterThanOrEqual(40);
    expect(await strip.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
    await expect(strip).toHaveClass(/more-right/);
    // As a finger does it.
    await strip.evaluate((e) => e.scrollTo(e.scrollWidth, 0));
    await expect(strip).toHaveClass(/more-left/);
    await expect(strip).not.toHaveClass(/more-right/);
  }
  await links.first().focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  await expect(links.last()).toBeFocused();
  await expect(links.last()).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/view=terms$/);
  await expect(links.last()).toHaveAttribute('aria-current', 'page');
  await expect(links.first()).not.toHaveAttribute('aria-current', 'page');
  // Opened by its address the last view is in sight at once.
  await page.reload();
  await expect(links.last()).toBeInViewport({ ratio: 0.95 });
  await page.goBack();
  await expect(links.first()).toHaveAttribute('aria-current', 'page');

  const path = page.getByRole('navigation', { name: 'Gdzie jesteś' });
  await expect(path).toHaveText(/Zobowiązania\s*\/\s*Kredyty/);
  await path.getByRole('link', { name: 'Kredyty' }).click();
  await expect(page).toHaveURL(/\/loans$/);
  await expect(path).toHaveText('Zobowiązania');
});

test('the views stay at the top while the page scrolls, and nothing in focus hides under them @phone', async ({
  page,
}) => {
  await signUp(page);
  const id = await addLoan(page);
  await page.goto(`/loans/${id}?view=schedule`);
  await expect(page.getByRole('heading', { name: 'Harmonogram rok po roku' })).toBeVisible();
  await page.evaluate(() => scrollTo(0, 500));
  await expect(page.getByRole('heading', { level: 1 })).not.toBeInViewport();
  await expect(viewLink(page, 'Harmonogram')).toBeInViewport({ ratio: 1 });
  const strip = (await views(page).boundingBox())!;
  expect(strip.y).toBeGreaterThanOrEqual(0);
  expect(strip.y).toBeLessThan(14);

  const button = page.locator('main ui-card button').first();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await button.focus();
  await button.evaluate((e) => e.scrollIntoView({ block: 'start' }));
  const box = (await button.boundingBox())!;
  const band = (await page.locator('app-header header').boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(band.y + band.height);
  await loanView(page, 'Przegląd');
  await expect(page).toHaveURL(new RegExp(`/loans/${id}$`));
});

test('other actions of a screen are in one menu, closed by Escape and by a choice @phone', async ({
  page,
}) => {
  await signUp(page);
  const id = await addLoan(page);
  await page.goto(`/loans/${id}`);
  const main = page.getByRole('button', { name: 'Nadpłata lub zmiana stopy' });
  await expect(main).toBeVisible();
  const more = page.getByRole('button', { name: 'Więcej działań' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(more).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: 'Edytuj' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Edytuj' })).toBeHidden();
  await expect(more).toBeFocused();
  await (await headerAction(page, 'Usuń kredyt')).click();
  await expect(page.getByRole('dialog', { name: 'Usunąć Mieszkanie?' })).toBeVisible();
  await expect(more).toHaveAttribute('aria-expanded', 'false');
});

test('with less transparency asked for in the system the glass is solid', async ({ page }) => {
  await signUp(page);
  await page.goto('/transactions');
  const strip = views(page);
  const look = () =>
    strip.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).backdropFilter]);
  expect(await look()).toEqual(['rgba(16, 14, 54, 0.42)', 'blur(14px) saturate(1.7)']);
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }],
  });
  expect((await look())[0]).toBe('rgb(28, 30, 84)');
});

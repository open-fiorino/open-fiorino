import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { type APIRequestContext, type Browser, expect, type Page } from '@playwright/test';
import { flaws, headerFlaws } from './flaws';
import { apiToken, noSidewaysScroll, signUp, sql, upload, xtbFile } from './helpers';
import { SCREENS } from './seed';
import { test } from './seeded';

const KEY = 'openfiorino.amounts';
const HIDE = 'Ukryj kwoty';
const MARK = '•••';
const MONEY = /[−+-]?\d[\d   ]*(?:,\d+)?\s?(?:zł|PLN|USD|EUR)/g;
const SHORT = /\d\s?(?:tys\.|mln)/;
const digits = (s: string) => s.replace(/[^\d,]/g, '').replace(/,0+$/, '');
/** Amounts of the seeded home as its screens write them, without spaces. */
const SEEDED = ['1312,4', '123456,78', '219200', '1380000', '1725000', '1999999,99', '98765,43', '23456,78'];

/** Amounts typed into the texts of the app, such as legal limits: they say nothing about the person. */
const TEXTS = new Set(
  ['apps/web/src/i18n/pl.json', 'apps/api/src/i18n/pl.json'].flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(MONEY)].map((m) => digits(m[0])),
  ),
);

/** Quotes and prices of shares: public numbers that stay. */
async function quotes(request: APIRequestContext): Promise<Set<string>> {
  const out = new Set<string>();
  const walk = (x: unknown, key = '') => {
    if (typeof x === 'number' && /price|close/i.test(key))
      out.add(digits(x.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })));
    else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(v, k);
  };
  for (const url of ['/api/investments/portfolio', '/api/investments/operations?pageSize=100'])
    walk(await (await request.get(url)).json());
  return out;
}

/** Every text a person or a screen reader gets: text, SVG, names, titles and the title of the page. */
const pageTexts = (page: Page) =>
  page.evaluate(() => {
    const out = [document.title];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode())
      if (!walker.currentNode.parentElement?.closest('style, script'))
        out.push(walker.currentNode.textContent!);
    for (const el of document.querySelectorAll('*'))
      for (const a of el.attributes)
        if (
          /^(aria-|title$|alt$|placeholder$|data-|content$|value$)/.test(a.name) &&
          !(el instanceof HTMLInputElement)
        )
          out.push(a.value);
    return out.filter((t) => /\d/.test(t));
  });

function leaks(texts: string[], allowed: Set<string>): string[] {
  return texts.filter((t) => {
    const flat = t.replace(/[\s  ]/g, '');
    return (
      SHORT.test(t) ||
      SEEDED.some((s) => flat.includes(s)) ||
      [...t.matchAll(MONEY)].some((m) => !allowed.has(digits(m[0])))
    );
  });
}

const hidden = (page: Page) => page.addInitScript((key) => localStorage.setItem(key, 'hidden'), KEY);
const band = (page: Page) => page.getByRole('button', { name: HIDE });

for (const view of SCREENS) {
  test(`${view} shows no amount of the home while amounts are hidden`, async ({ page, open }) => {
    const allowed = new Set([...TEXTS, ...(await quotes(page.request))]);
    await hidden(page);
    await open(view);
    if (view !== '/start') await expect(band(page)).toHaveAttribute('aria-pressed', 'true');
    expect(leaks(await pageTexts(page), allowed)).toEqual([]);
  });
}

test('percentages and public quotes stay while amounts are hidden', async ({ page, open }) => {
  const prices = [...(await quotes(page.request))];
  await hidden(page);
  await open('/investments/assets');
  const texts = (await pageTexts(page)).join('\n');
  expect(texts).toMatch(/[+−]?\d+,\d%/);
  expect(prices.some((p) => texts.replace(/[\s ]/g, '').includes(`${p}zł`))).toBe(true);
  await expect(page.getByText(/•••\s*zł/).first()).toBeVisible();
  await open('/dashboard');
  expect((await pageTexts(page)).join('\n')).toMatch(/\d+,\d%/);
});

test('hidden amounts stay hidden after a reload without a frame of them, and only on this device', async ({
  page,
  open,
  browser,
  home,
}) => {
  await open('/dashboard');
  const shown = [...new Set((await pageTexts(page)).flatMap((t) => [...t.matchAll(MONEY)].map((m) => m[0])))]
    .filter((m) => !TEXTS.has(digits(m)) && digits(m) !== '0')
    .slice(0, 12);
  expect(shown.length).toBeGreaterThan(2);
  await band(page).click();
  await expect(band(page)).toHaveAttribute('aria-pressed', 'true');
  await page.addInitScript((amounts) => {
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    const look = (text: string | null) => {
      for (const a of amounts) if (text?.includes(a)) seen.push(a);
    };
    new MutationObserver((changes) => {
      for (const c of changes) {
        if (c.type === 'attributes') look((c.target as Element).getAttribute(c.attributeName!));
        else if (c.type === 'characterData') look(c.target.textContent);
        else for (const n of c.addedNodes) look(n.textContent);
      }
      look(document.title);
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  }, shown);
  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(band(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(MARK).first()).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);

  const other = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    storageState: home.state,
  });
  const there = await other.newPage();
  await there.goto('/dashboard');
  await expect(there.getByRole('button', { name: HIDE })).toHaveAttribute('aria-pressed', 'false');
  await expect(there.getByText(shown[0]!).first()).toBeVisible();
  await other.close();

  await band(page).click();
  await expect(page.getByText(shown[0]!).first()).toBeVisible();
});

test('toggling keeps what is typed in a form and the place on the page', async ({ page, open }) => {
  await open('/loans/new');
  const name = page.getByLabel('Nazwa', { exact: true });
  await name.fill('Kredyt na dom Oli');
  const amount = page.getByLabel('Kwota kredytu');
  await amount.fill('350000');
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(100);
  const place = async () => (await amount.boundingBox())!.y;
  const at = await place();
  await band(page).click();
  await expect(band(page)).toHaveAttribute('aria-pressed', 'true');
  expect(Math.abs((await place()) - at)).toBeLessThan(2);
  await expect(name).toHaveValue('Kredyt na dom Oli');
  await expect(amount).toHaveValue('350000');
  await band(page).click();
  await expect(band(page)).toHaveAttribute('aria-pressed', 'false');
  expect(Math.abs((await place()) - at)).toBeLessThan(2);
  await expect(name).toHaveValue('Kredyt na dom Oli');
});

/** Each kind of chart with axes or bubbles, on a screen of the seeded home. */
const CHARTS: [view: string, chart: string][] = [
  ['/investments', 'ui-time-chart'],
  ['/reports', 'ui-bar-chart'],
  ['/dashboard', 'ui-pace-chart'],
  ['/budget', 'ui-sankey'],
  ['/investments/assets?view=map', 'ui-treemap'],
  ['/loans/plan', 'ui-compare-bars'],
  ['/budget/spending', 'ui-ring'],
];

test('axes and bubbles of every kind of chart show the mark', async ({ page, open }) => {
  const allowed = new Set([...TEXTS, ...(await quotes(page.request))]);
  await hidden(page);
  const found: string[] = [];
  for (const [view, kind] of CHARTS) {
    await open(view);
    const chart = page.locator(kind).first();
    await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    if (box) await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.4);
    await page.waitForTimeout(150);
    const texts = await chart.evaluate((el) => {
      const out = [el.textContent ?? ''];
      for (const e of [el, ...el.querySelectorAll('*')])
        for (const a of e.attributes) if (/^(aria-|title$)/.test(a.name)) out.push(a.value);
      return out;
    });
    const all = texts.join(' ');
    if (!all.includes(MARK)) found.push(`${view} ${kind}: no mark`);
    for (const t of leaks(texts, allowed)) found.push(`${view} ${kind}: ${t.slice(0, 120)}`);
  }
  expect(found).toEqual([]);
});

test('a reminder and a notice with an amount from the server show the mark', async ({ page }) => {
  await signUp(page);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await page.request.post('/api/bills', {
    data: { name: 'Prąd', kind: 'payment', amount: 4321.09, cycle: 'monthly', anchor: tomorrow },
  });
  await upload(
    page.request,
    xtbFile([
      ['Stock purchase', 'CCC.PL', '2026-01-05T10:00:00', -500, 'OPEN BUY 5 @ 100.00'],
      ['Stock sale', 'CCC.PL', '2026-03-02T10:00:00', 1200, 'CLOSE BUY 8 @ 150.00'],
    ]),
  );
  await page.goto('/dashboard');
  const reminder = page.locator('app-todo-row').filter({ hasText: 'Prąd' });
  await expect(reminder).toContainText('4 321,09');
  await band(page).click();
  await expect(reminder).toContainText(/•••\szł/);
  await expect(page.getByText('4 321,09')).toHaveCount(0);

  await page.goto('/tax?year=2026');
  await expect(page.getByText(`Sprzedaż ${MARK} szt. bez zakupu ${MARK} szt.`)).toBeVisible();
  await band(page).click();
  await expect(page.getByText('Sprzedaż 8 szt. bez zakupu 3 szt.')).toBeVisible();
  // Programs without the app get plain sentences.
  const plain = JSON.stringify(await (await page.request.get('/api/tax/pit38/2026')).json());
  expect(plain).toContain('Sprzedaż 8 szt. bez zakupu 3 szt.');
});

test('saved notes of an import hide their sums, while agents and downloads get them plain', async ({
  page,
}) => {
  await signUp(page);
  const file = (n: number) =>
    xtbFile(
      [['Stock purchase', 'CCC.PL', `2026-0${n}-05T10:00:00`, -500, 'OPEN BUY 5 @ 100.00']],
      `100000${n}`,
    );
  expect((await upload(page.request, file(1))).ok()).toBe(true);
  await page.goto('/import');
  await page.locator('app-source-import input[type=file]').last().setInputFiles(file(2));
  const review = page.getByTestId('broker-review');
  await review.getByRole('button', { name: /^Zwykły rachunek/ }).click();
  await review.getByRole('button', { name: /^Zapisz/ }).click();
  await expect(page.getByRole('heading', { name: 'Gotowe' })).toBeVisible();
  // One kept by an older version, one in English: both plain, as every note is kept.
  const older =
    'Suma operacji daje 1234.56 PLN, a plik podaje saldo 1300 PLN. Wyeksportuj historię od otwarcia rachunku.';
  const english =
    'The transactions add up to 77.5 USD, but the file gives a balance of -80.25 USD. Export the history from the opening of the account.';
  await sql(
    `UPDATE imports SET warnings = jsonb_build_array(CASE WHEN date_from < '2026-02-01' THEN $1 ELSE $2 END)
     WHERE filename = 'historia.xlsx'`,
    [older, english],
  );
  const saved = async () =>
    (await sql<{ w: string }>('SELECT warnings::text AS w FROM imports ORDER BY id')).map((r) => r.w);
  const kept = await saved();
  expect(kept.join()).not.toMatch(/[\uE000\uE001]/);

  await page.goto('/import');
  await band(page).click();
  const notes = page.getByRole('table').getByText('Uwagi: 1');
  await expect(notes).toHaveCount(2);
  for (const n of await notes.all()) await n.click();
  const table = page.getByRole('table');
  await expect(
    table.getByText(`Suma operacji daje ${MARK} PLN, a plik podaje saldo ${MARK} PLN.`, { exact: false }),
  ).toBeVisible();
  await expect(
    table.getByText(`add up to ${MARK} USD, but the file gives a balance of -${MARK} USD`, {
      exact: false,
    }),
  ).toBeVisible();
  await expect(table).not.toContainText('1234.56');
  await expect(table).not.toContainText('80.25');
  await band(page).click();
  await expect(table.getByText(older)).toBeVisible();
  await expect(table.getByText(english)).toBeVisible();
  expect(await saved()).toEqual(kept);

  const token = await apiToken(page.request, 'read');
  const agent = await (
    await page.request.get('/api/imports', { headers: { Authorization: `Bearer ${token}` } })
  ).text();
  expect(agent).toContain(older);
  expect(agent).not.toMatch(/\\u[eE]00[01]|[\uE000\uE001]/);
  const download = await (
    await page.request.get('/api/account/export', { headers: { 'X-Amounts': 'marked' } })
  ).text();
  expect(download).toContain('1234.56 PLN');
  expect(download).toContain('-80.25 USD');
  expect(download).not.toMatch(/\\u[eE]00[01]|[\uE000\uE001]/);
});

test('a blurred field shows its value on focus and saves the right amount @phone', async ({ page }) => {
  await signUp(page);
  await hidden(page);
  await page.goto('/savings?method=jars');
  await page.getByTestId('preview').getByRole('button', { name: 'Włącz dodatek' }).click();
  await page.goto('/savings/jars');
  await page.locator('ui-empty').getByRole('button', { name: 'Dodaj skarbonkę' }).click();
  const form = page.getByRole('dialog', { name: 'Nowa skarbonka' });
  await form.getByLabel('Na co').fill('Rower');
  const target = form.getByLabel('Cel');
  await target.fill('2400');
  await form.getByLabel('Już odłożone').fill('300');
  const look = () => target.evaluate((e) => getComputedStyle(e).color);
  expect(await look()).toBe('rgba(0, 0, 0, 0)');
  await target.focus();
  expect(await look()).not.toBe('rgba(0, 0, 0, 0)');
  await expect(target).toHaveValue('2400');
  await form.getByRole('button', { name: 'Dodaj skarbonkę' }).click();
  await expect(page.getByText('Skarbonka Rower dodana.')).toBeVisible();
  await expect(page.getByTestId('jar-Rower')).toContainText(`${MARK} zł`);
  const jars = (await (await page.request.get('/api/savings/jars')).json()).items;
  expect(jars[0]).toMatchObject({ target: 2400, saved: 300 });
});

test('the share window offers only percentages while amounts are hidden', async ({ page, open }) => {
  await hidden(page);
  await open('/investments/results');
  await page
    .getByRole('button', { name: /^Udostępnij/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Kwoty są ukryte, więc karta pokaże tylko procenty.')).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'Kwoty' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Kwoty' })).toHaveCount(0);
});

for (const view of ['/dashboard', '/investments', '/budget'])
  test(`${view} holds at 390 and 1280 px while amounts are hidden`, async ({ page, open }) => {
    await hidden(page);
    const found: string[] = [];
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await open(view);
      found.push(
        ...[...(await page.evaluate(flaws)), ...(await page.evaluate(headerFlaws))].map(
          (f) => `@${width}: ${f}`,
        ),
      );
      await noSidewaysScroll(page);
    }
    expect(found).toEqual([]);
  });

/** The amount of a seeded transaction in the table of transactions. */
const amountOf = (page: Page, name: string) =>
  page.getByRole('row').filter({ hasText: name }).first().locator('ui-amount');
const blurFont = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].some((f) => f.family.includes('Hidden amount') && f.status === 'loaded');
  });

test('amounts of different length are blurred digits of one width while hidden', async ({ page, open }) => {
  await open('/transactions');
  const width = async (name: string) => (await amountOf(page, name).boundingBox())!.width;
  expect(Math.abs((await width('NETFLIX')) - (await width('BIEDRONKA')))).toBeGreaterThan(5);
  await band(page).click();
  await expect(amountOf(page, 'NETFLIX')).toContainText(MARK);
  expect(await blurFont(page)).toBe(true);
  expect(Math.abs((await width('NETFLIX')) - (await width('BIEDRONKA')))).toBeLessThan(0.5);
  // The blur takes the colour of the amount: a loss stays red.
  const colour = await amountOf(page, 'NETFLIX')
    .locator('strong')
    .evaluate((e) => getComputedStyle(e).color);
  expect(colour).not.toBe('rgba(0, 0, 0, 0)');
});

test('a typed password stays a row of plain dots, not blurred stand-in digits', async ({ page, open }) => {
  await hidden(page);
  await open('/transactions');
  expect(await blurFont(page)).toBe(true);
  const widths = await page.evaluate(() => {
    const field = Object.assign(document.createElement('input'), { type: 'password', value: 'secret-word' });
    document.querySelector('main')!.append(field);
    const measure = (font: string) => {
      const span = Object.assign(document.createElement('span'), { textContent: '••••••••' });
      span.style.font = font;
      document.body.append(span);
      const width = span.getBoundingClientRect().width;
      span.remove();
      return width;
    };
    const style = getComputedStyle(field);
    const own = measure(style.font);
    const plain = measure(`${style.fontWeight} ${style.fontSize} 'Geist Variable', system-ui, sans-serif`);
    field.remove();
    return { own, plain, family: style.fontFamily };
  });
  expect(widths.family).not.toContain('Hidden amount');
  expect(Math.abs(widths.own - widths.plain)).toBeLessThan(0.5);
});

test('a copied amount and its name for screen readers give the mark, not stand-in digits', async ({
  page,
  open,
}) => {
  await hidden(page);
  await open('/transactions');
  const amount = amountOf(page, 'NETFLIX');
  await expect(amount).toContainText(MARK);
  await amount.locator('strong').selectText();
  const copied = await page.evaluate(() => getSelection()!.toString());
  expect(copied).toContain(MARK);
  expect(copied).not.toMatch(/\d/);
  const spoken = await amount.ariaSnapshot();
  expect(spoken).toContain(MARK);
  expect(spoken).not.toMatch(/\d/);
  // Only the font draws the stand-in digits: no text, attribute or generated content holds them.
  const generated = await amount.evaluate((el) =>
    [el, ...el.querySelectorAll('*')].flatMap((e) =>
      ['::before', '::after'].map((p) => getComputedStyle(e, p).content),
    ),
  );
  expect(generated.filter((c) => /\d/.test(c))).toEqual([]);
});

/** The first known tags of WOFF2, by their number in a table entry. */
const TAGS =
  'cmap head hhea hmtx maxp name OS/2 post cvt fpgm glyf loca prep CFF VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG sbix'.split(
    ' ',
  );

/** The tables of a WOFF2 file, unpacked: enough to see what a browser is given. */
function woff2Tables(file: Buffer): Map<string, Buffer> {
  let at = 48;
  const base128 = () => {
    let n = 0;
    for (;;) {
      const b = file[at++]!;
      n = n * 128 + (b & 127);
      if (!(b & 128)) return n;
    }
  };
  const entries: [string, number][] = [];
  for (let i = 0; i < file.readUInt16BE(12); i++) {
    const flags = file[at++]!;
    let tag = TAGS[flags & 63] ?? '';
    if ((flags & 63) === 63) {
      tag = file.toString('latin1', at, at + 4).trim();
      at += 4;
    }
    const length = base128();
    const version = flags >> 6;
    const transformed = ['glyf', 'loca'].includes(tag) ? version === 0 : version !== 0;
    entries.push([tag, transformed ? base128() : length]);
  }
  const data = brotliDecompressSync(file.subarray(at, at + file.readUInt32BE(20)));
  const out = new Map<string, Buffer>();
  let from = 0;
  for (const [tag, length] of entries) {
    out.set(tag, data.subarray(from, from + length));
    from += length;
  }
  return out;
}

/** The faces of the blur font in the page's style sheets, as written. */
const blurFaces = (page: Page) =>
  page.evaluate(() =>
    [...document.styleSheets]
      .flatMap((s) => [...s.cssRules])
      .filter((r): r is CSSFontFaceRule => r instanceof CSSFontFaceRule)
      .filter((r) => r.style.getPropertyValue('font-family').includes('Hidden amount'))
      .map((r) => ({
        src: r.style.getPropertyValue('src'),
        weight: r.style.getPropertyValue('font-weight'),
      })),
  );

/** Forces the COLRv0 font, as Safari gets it: a later face with the same descriptors wins. */
const forceColrV0 = (page: Page) =>
  page.addStyleTag({
    content: ['400', '500 900']
      .map(
        (w) => `@font-face { font-family: 'Hidden amount'; font-weight: ${w}; font-display: block;
          unicode-range: U+2022; src: url('/fonts/hidden-amount-colrv0-${w.slice(0, 3)}.woff2') format('woff2'); }`,
      )
      .join('\n'),
  });

test('a browser without COLRv1 is given a small COLRv0 font Safari can draw', async ({ page, open }) => {
  await open('/transactions');
  const faces = await blurFaces(page);
  expect(faces).toHaveLength(2);
  for (const { src } of faces) {
    const sources = src.split(/,\s*(?=url)/);
    expect(sources).toHaveLength(2);
    expect(sources[0]).toMatch(/hidden-amount-\d{3}\.woff2.*tech\(color-COLRv1\)$/i);
    // Safari has no COLRv1 and skips the first source; a browser with neither skips both and shows the plain mark.
    expect(sources[1]).toMatch(/hidden-amount-colrv0-\d{3}\.woff2.*tech\(color-COLRv0\)$/i);
  }
  for (const weight of ['400', '500']) {
    const file = Buffer.from(
      await (await page.request.get(`/fonts/hidden-amount-colrv0-${weight}.woff2`)).body(),
    );
    expect(file.length).toBeLessThan(2048);
    const tables = woff2Tables(file);
    expect([...tables.keys()].sort()).toEqual(
      ['COLR', 'CPAL', 'OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post'].sort(),
    );
    const colr = tables.get('COLR')!;
    expect(colr.readUInt16BE(0)).toBe(0);
    expect(colr.readUInt16BE(2)).toBe(1);
    const layers = colr.readUInt16BE(12);
    expect(layers).toBeGreaterThan(3);
    expect(layers).toBeLessThanOrEqual(16);
    const cpal = tables.get('CPAL')!;
    expect(cpal.readUInt16BE(0)).toBe(0);
    const first = cpal.readUInt32BE(8);
    const alphas = Array.from({ length: cpal.readUInt16BE(2) }, (_, i) => cpal[first + i * 4 + 3]!);
    expect(alphas.every((a) => a > 0 && a < 255)).toBe(true);
    expect(cpal.readUInt16BE(4)).toBe(2);
    const tone = (palette: number) => {
      const at = first + cpal.readUInt16BE(12 + palette * 2) * 4;
      return cpal[at]! + cpal[at + 1]! + cpal[at + 2]!;
    };
    expect(tone(1)).toBeGreaterThan(tone(0) + 300);
  }
});

/** The strongest contrast (3:1 is the floor for shapes) between the COLRv0 blur of a mark put into `host` and what is under it. */
async function blurContrast(browser: Browser, page: Page, host: string): Promise<number> {
  const box = await page
    .locator(host)
    .first()
    .evaluate((e) => {
      const probe = document.createElement('span');
      probe.className = 'probe';
      probe.textContent = '•••';
      e.append(probe);
      const r = probe.getBoundingClientRect();
      return { x: r.x - 4, y: r.y, width: r.width + 8, height: r.height };
    });
  const shot = async (shown: boolean) => {
    await page.evaluate(async (shown) => {
      document.querySelector<HTMLElement>('.probe')!.style.visibility = shown ? '' : 'hidden';
      await document.fonts.ready;
    }, shown);
    return (await page.screenshot({ clip: box, animations: 'disabled' })).toString('base64');
  };
  const [blur, under] = [await shot(true), await shot(false)];
  await page.evaluate(() => document.querySelector('.probe')!.remove());
  // Read in an empty page: the app's own policy lets no images in from data.
  const reader = await browser.newPage();
  const best = await reader.evaluate(
    async (pngs) => {
      const pixels = await Promise.all(
        pngs.map(async (png) => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!;
          canvas.drawImage(bitmap, 0, 0);
          return canvas.getImageData(0, 0, bitmap.width, bitmap.height).data;
        }),
      );
      const light = (c: ArrayLike<number>) => {
        const [r, g, b] = [c[0]!, c[1]!, c[2]!].map((v) => {
          const x = v / 255;
          return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      let best = 1;
      for (let i = 0; i < pixels[0]!.length; i += 4) {
        const [a, b] = [light(pixels[0]!.subarray(i, i + 3)), light(pixels[1]!.subarray(i, i + 3))];
        best = Math.max(best, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
      }
      return best;
    },
    [blur, under],
  );
  await reader.close();
  return best;
}

test('with the COLRv0 font the blur stands out on white, a dark button and the neon band', async ({
  browser,
  page,
  open,
}) => {
  await hidden(page);
  await open('/envelopes');
  await forceColrV0(page);
  await page.evaluate(() => document.fonts.ready);
  const dark = async (host: string) => {
    await expect(page.locator(host).first()).toHaveCSS('font-palette', '--amount-on-dark');
    expect(await blurContrast(browser, page, host), host).toBeGreaterThan(3);
  };
  await dark('app-header header h1');
  await dark('[appMain]');
  expect(await blurContrast(browser, page, 'main h2'), 'on white').toBeGreaterThan(3);
  await page.getByRole('button', { name: /^Hobby / }).click();
  await dark('dialog button[uiButton].v-primary');
});

test('amounts have one width with the COLRv1 and the COLRv0 font, and only one is downloaded', async ({
  page,
  open,
}) => {
  const fonts: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/fonts/hidden-amount')) fonts.push(new URL(r.url()).pathname);
  });
  await hidden(page);
  await open('/transactions');
  await expect(amountOf(page, 'NETFLIX')).toContainText(MARK);
  expect(await blurFont(page)).toBe(true);
  const widths = () =>
    Promise.all(['NETFLIX', 'BIEDRONKA'].map(async (n) => (await amountOf(page, n).boundingBox())!.width));
  const before = await widths();
  expect(fonts.length).toBeGreaterThan(0);
  expect(fonts.filter((f) => f.includes('colrv0'))).toEqual([]);

  await forceColrV0(page);
  await expect
    .poll(() =>
      page.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].filter((f) => f.family.includes('Hidden amount') && f.status === 'loaded')
          .length;
      }),
    )
    .toBeGreaterThan(1);
  expect(fonts.some((f) => f.includes('colrv0'))).toBe(true);
  const after = await widths();
  for (const [i, w] of after.entries()) expect(Math.abs(w - before[i]!)).toBeLessThan(0.5);
});

test('a masked e-mail address on an invitation stays plain dots while amounts are hidden', async ({
  browser,
}) => {
  const guest = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  const page = await guest.newPage();
  await page.route('**/api/auth/invite/*', (r) =>
    r.fulfill({ json: { email: 'b•••@e•••.com', role: 'viewer' } }),
  );
  await page.route('**/api/public/home-invites/*', (r) => r.fulfill({ json: { name: 'B' } }));
  await page.route('**/api/auth/me', (r) => r.fulfill({ status: 401, json: {} }));
  await hidden(page);
  await page.goto('/invite/some-token');
  const mail = page.getByText(/Do logowania służy adres b•••@e•••\.com/);
  await expect(mail).toBeVisible();
  expect(await mail.evaluate((e) => getComputedStyle(e).fontFamily)).not.toContain('Hidden amount');
  await guest.close();
});

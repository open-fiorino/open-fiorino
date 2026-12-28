import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type APIRequestContext, type Download, expect, type Page, test } from '@playwright/test';
import { signUp, upload, xtbFile } from './helpers';

const HISTORY: Parameters<typeof xtbFile>[0] = [
  ['Deposit', null, '2024-03-04T08:00:00', 20000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2024-03-04T10:00:00', -6000, 'OPEN BUY 60 @ 100.00'],
  ['Stock purchase', 'ETFW.PL', '2025-01-06T10:00:00', -9000, 'OPEN BUY 90 @ 100.00'],
];

const hasFfmpeg = ['ffmpeg', 'ffprobe'].every((p) => spawnSync(p, ['-version']).status === 0);

async function withHistory(page: Page) {
  await signUp(page);
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await settled(page.request);
}

async function settled(request: APIRequestContext) {
  await expect
    .poll(async () => (await (await request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
}

/** No share sheet, so the file is downloaded and can be read. */
const download = (page: Page) =>
  page.addInitScript(() => Object.defineProperty(navigator, 'canShare', { value: undefined }));

async function openPortfolio(page: Page) {
  await page.goto('/investments');
  await page.getByRole('button', { name: 'Udostępnij wynik portfela' }).click();
  const dialog = page.getByRole('dialog', { name: 'Udostępnij: mój portfel' });
  await expect(dialog.getByRole('img', { name: /^Mój portfel/ })).toBeVisible();
  await dialog.locator('summary', { hasText: 'Wygląd' }).click();
  return dialog;
}

/** RGB pixels of frame `n` of a film, or of a picture. */
function pixels(file: string, n = 0) {
  const r = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-vf',
      `select=eq(n\\,${n})`,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  expect(r.status, r.stderr.toString()).toBe(0);
  return r.stdout;
}

const difference = (a: Buffer, b: Buffer) => {
  expect(a.length).toBe(b.length);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
  return sum / a.length;
};

/** Pixels of the foot of a card between `from` and `to` that are dark (`ink`) or white, as the wordmark draws them. */
const foot = (rgb: Buffer, from: number, to: number, ink: 'dark' | 'white') => {
  let n = 0;
  for (let y = 1240; y < 1292; y++)
    for (let x = from; x < to; x++) {
      const at = (y * 1080 + x) * 3;
      const sum = rgb[at]! + rgb[at + 1]! + rgb[at + 2]!;
      if (ink === 'dark' ? sum < 200 : sum > 735) n++;
    }
  return n;
};

const save = async (file: Download, dir: string) => {
  const path = join(dir, file.suggestedFilename());
  await file.saveAs(path);
  return path;
};

test('the portfolio card is a film by default: an H.264 MP4 that starts and ends on the picture @phone', async ({
  page,
}) => {
  test.skip(!hasFfmpeg, 'needs ffmpeg and ffprobe');
  test.slow();
  await download(page);
  const scripts: string[] = [];
  page.on('response', async (r) => {
    if (r.url().endsWith('.js')) scripts.push(await r.text().catch(() => ''));
  });
  await withHistory(page);
  const dialog = await openPortfolio(page);
  const share = dialog.getByRole('button', { name: /^(Udostępnij|Przygotowuję film…)$/ });
  await expect(dialog.getByRole('button', { name: 'Film', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // A change while the film is made stops it and makes the right one.
  await expect(share).toHaveText('Przygotowuję film…');
  await expect(share).toBeDisabled();
  await dialog.getByRole('button', { name: 'Jasne' }).click();
  await expect(share).toHaveText('Udostępnij', { timeout: 30_000 });

  const dir = mkdtempSync(join(tmpdir(), 'film-'));
  try {
    const film = page.waitForEvent('download');
    await share.click();
    const filmPath = await save(await film, dir);
    expect(filmPath.endsWith('moj-portfel.mp4')).toBe(true);
    await expect(dialog.getByText('Film jest w pobranych plikach.')).toBeVisible();

    const probe = spawnSync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'stream=codec_name,width,height,r_frame_rate,nb_frames:format=duration,format_name',
      '-of',
      'json',
      filmPath,
    ]);
    const info = JSON.parse(probe.stdout.toString());
    expect(info.streams).toEqual([
      { codec_name: 'h264', width: 1080, height: 1350, r_frame_rate: '30/1', nb_frames: '162' },
    ]);
    expect(info.format.format_name).toContain('mp4');
    expect(Number(info.format.duration)).toBeCloseTo(5.4, 1);

    await dialog.getByRole('button', { name: 'Obraz' }).click();
    await expect(share).toBeEnabled();
    const still = page.waitForEvent('download');
    await share.click();
    const picturePath = await save(await still, dir);
    expect(picturePath.endsWith('moj-portfel.png')).toBe(true);

    const picture = pixels(picturePath);
    expect(difference(pixels(filmPath), picture)).toBeLessThan(3);
    expect(difference(pixels(filmPath, 161), picture)).toBeLessThan(3);

    // The card ends with the wordmark at the right edge, also while the chart is drawn, and no typed name before it.
    for (const card of [picture, pixels(filmPath, 60)]) {
      expect(foot(card, 840, 1008, 'dark')).toBeGreaterThan(300);
      expect(foot(card, 1008, 1080, 'dark')).toBe(0);
      expect(foot(card, 560, 820, 'dark')).toBe(0);
    }
    await dialog.getByRole('button', { name: 'Neon' }).click();
    const neon = page.waitForEvent('download');
    await share.click();
    const neonPicture = pixels(await save(await neon, dir));
    expect(foot(neonPicture, 840, 1008, 'white')).toBeGreaterThan(300);
    expect(foot(neonPicture, 560, 820, 'white')).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  await expect.poll(() => scripts.some((s) => s.includes('Mediabunny v'))).toBe(true);
});

test('the library of the film is loaded only when a film is made', async ({ page }) => {
  const scripts: string[] = [];
  page.on('response', async (r) => {
    if (r.url().endsWith('.js')) scripts.push(await r.text().catch(() => ''));
  });
  await withHistory(page);
  await page.goto('/investments/assets?view=mix');
  await page.getByRole('button', { name: 'Udostępnij skład portfela' }).click();
  const dialog = page.getByRole('dialog', { name: 'Udostępnij: skład portfela' });
  await dialog.locator('summary', { hasText: 'Wygląd' }).click();
  await expect(dialog.getByRole('button', { name: 'Obraz' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'Udostępnij', exact: true })).toBeEnabled();
  expect(scripts.length).toBeGreaterThan(0);
  expect(scripts.some((s) => s.includes('Mediabunny v'))).toBe(false);

  await dialog.getByRole('button', { name: 'Film', exact: true }).click();
  await expect.poll(() => scripts.some((s) => s.includes('Mediabunny v'))).toBe(true);
});

test('without an encoder only the picture is offered, with the reason', async ({ page }) => {
  await download(page);
  await page.addInitScript(() => delete (window as { VideoEncoder?: unknown }).VideoEncoder);
  await withHistory(page);
  const dialog = await openPortfolio(page);
  await expect(dialog.getByText('Ta przeglądarka nie umie zapisać filmu, więc zostaje obraz.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Film', exact: true })).toHaveCount(0);
  const file = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Udostępnij', exact: true }).click();
  expect((await file).suggestedFilename()).toBe('moj-portfel.png');
});

test('with reduced motion the picture comes first and the preview stands still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withHistory(page);
  const dialog = await openPortfolio(page);
  await expect(dialog.getByRole('button', { name: 'Obraz' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Film', exact: true }).click();
  const preview = dialog.getByRole('img', { name: /^Mój portfel/ });
  const look = () => preview.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const first = await look();
  await page.waitForTimeout(1500);
  expect(await look()).toBe(first);
});

import { expect, type APIRequestContext, test } from '@playwright/test';
import { signUp } from './helpers';

const nb = (s: string) => s.replace(/\s+/g, ' ');
const month = new Date().toISOString().slice(0, 7);
const later = (n: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

async function jar(r: APIRequestContext, data: Record<string, unknown>) {
  const answer = await r.post('/api/savings/jars', { data: { day: `${month}-01`, ...data } });
  expect(answer.ok()).toBe(true);
  return (await answer.json()).id as number;
}

test('the goal card shows the share of the jar; a name typed for it stays on the picture @phone', async ({
  page,
}) => {
  await signUp(page);
  expect((await page.request.put('/api/savings', { data: { jars: true } })).ok()).toBe(true);
  const id = await jar(page.request, { name: 'Poduszka', target: 1000, monthly: 100, initial: 250 });
  await jar(page.request, { name: 'Na co dzień', monthly: 50 });

  const card = await (await page.request.get(`/api/savings/jars/${id}/card`)).json();
  expect(card).toMatchObject({
    share: 0.35,
    shares: [0.25, 0.35],
    done: false,
    finish: later(7),
    amounts: null,
  });
  expect(JSON.stringify(card)).not.toMatch(/1000|250|350|saved|target/);
  const withAmounts = await (await page.request.get(`/api/savings/jars/${id}/card?amounts=1`)).json();
  expect(withAmounts.amounts).toEqual({ target: 1000, saved: 350, path: [250, 350], left: 650 });

  const changes: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/api/savings')) changes.push(`${r.method()} ${r.url()}`);
  });
  await page.goto('/savings/jars');
  await expect(page.getByTestId('jar-Poduszka')).toContainText('350');
  await expect(page.getByRole('button', { name: 'Udostępnij drogę do celu: Na co dzień' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Udostępnij drogę do celu: Poduszka' }).click();
  const dialog = page.getByRole('dialog', { name: 'Udostępnij: mój cel' });
  const picture = dialog.getByRole('img');
  await expect(picture).toHaveAttribute(
    'aria-label',
    /^Poduszka: odłożone 35% celu\. W tym tempie cel osiągnę/,
  );

  await dialog.getByLabel('Nazwa na karcie').fill('Na wakacje');
  await expect(picture).toHaveAttribute('aria-label', /^Na wakacje: odłożone 35% celu\./);
  await dialog.getByRole('button', { name: 'Kwoty' }).click();
  await expect
    .poll(async () => nb((await picture.getAttribute('aria-label'))!))
    .toMatch(/^Na wakacje: odłożone 350 zł z 1 000 zł\./);
  await expect(dialog.getByRole('button', { name: 'Udostępnij', exact: true })).toBeEnabled();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('jar-Poduszka')).toBeVisible();
  const names = (await (await page.request.get('/api/savings/jars')).json()).items.map(
    (j: { name: string }) => j.name,
  );
  expect(names).toEqual(['Na co dzień', 'Poduszka'].sort());
  expect(changes).toEqual([]);
  await page.getByRole('button', { name: 'Udostępnij drogę do celu: Poduszka' }).click();
  await expect(dialog.getByLabel('Nazwa na karcie')).toHaveValue('Poduszka');
});

test('the goal card has no month without a pace and no card for a jar without a goal', async ({ page }) => {
  await signUp(page);
  expect((await page.request.put('/api/savings', { data: { jars: true } })).ok()).toBe(true);
  const still = await jar(page.request, { name: 'Stoi', target: 1000, monthly: 0, initial: 100 });
  const done = await jar(page.request, { name: 'Gotowe', target: 100, monthly: 0, initial: 150 });
  const loose = await jar(page.request, { name: 'Luźne', monthly: 10 });
  expect(await (await page.request.get(`/api/savings/jars/${still}/card`)).json()).toMatchObject({
    finish: null,
    done: false,
  });
  expect(await (await page.request.get(`/api/savings/jars/${done}/card`)).json()).toMatchObject({
    done: true,
    reached: month,
    share: 1.5,
  });
  expect((await page.request.get(`/api/savings/jars/${loose}/card`)).status()).toBe(404);

  await page.goto('/savings/jars');
  await page.getByRole('button', { name: 'Udostępnij drogę do celu: Stoi' }).click();
  await expect(page.getByRole('dialog').getByRole('img')).toHaveAttribute(
    'aria-label',
    'Stoi: odłożone 10% celu. Do celu brakuje 90%.',
  );
});

import { expect, test } from '@playwright/test';
import { noSidewaysScroll, signUp } from './helpers';

test('the file step shows only the file; how to get it opens in a window, by keyboard too @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/import');
  await page.getByRole('button', { name: /^XTB/ }).click();
  const file = page.getByRole('region', { name: /xStation/ });
  await expect(file.getByText('Excel, CSV, HTML')).toBeVisible();
  await expect(file.getByRole('button', { name: 'Wybierz plik' })).toBeVisible();
  await expect(file).not.toContainText('Cash Operations');
  await noSidewaysScroll(page);

  const open = file.getByRole('button', { name: /^Jak to zrobić\?/ });
  await open.focus();
  await page.keyboard.press('Enter');
  const how = page.getByRole('dialog', { name: /xStation/ });
  await expect(how.getByRole('listitem').first()).toContainText('Otwórz xStation');
  await expect(how).toContainText('Po czym poznasz plik');
  await page.keyboard.press('Escape');
  await expect(how).toHaveCount(0);
  await expect(open).toBeFocused();
});

test('a file is dropped with a mouse; a touch screen offers only the button', async ({ page, browser }) => {
  await signUp(page);
  await page.goto('/import');
  const drop = page.locator('ui-file-drop');
  await expect(drop).toContainText('Upuść go tutaj');
  const file = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['a;b'], 'nieznany.csv', { type: 'text/csv' }));
    return data;
  });
  await drop.dispatchEvent('drop', { dataTransfer: file });
  await expect(page.getByRole('heading', { name: 'Co to za plik?' })).toBeVisible();

  const phone = await browser.newContext({
    storageState: await page.context().storageState(),
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const touch = await phone.newPage();
  await touch.goto('/import');
  await expect(touch.locator('ui-file-drop').getByRole('button', { name: 'Wybierz plik' })).toBeVisible();
  await expect(touch.locator('main')).not.toContainText(/upuść/i);
  await touch.getByRole('button', { name: /^XTB/ }).click();
  await expect(touch.locator('ui-file-drop').first()).toBeVisible();
  await expect(touch.locator('main')).not.toContainText(/upuść/i);
  await phone.close();
});

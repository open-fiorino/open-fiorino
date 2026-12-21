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

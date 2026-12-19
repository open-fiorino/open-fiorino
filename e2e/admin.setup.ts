import { expect, test as setup } from '@playwright/test';
import { ADMIN } from './helpers';

setup('the first account is the administrator', async ({ request }) => {
  const r = await request.post('/api/auth/register', { data: ADMIN });
  expect(r.ok()).toBe(true);
});

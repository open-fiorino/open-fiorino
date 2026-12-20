import { type APIRequestContext, expect } from '@playwright/test';

type Item = { type: string; date: string; amount: number; comment?: string; payer?: string };

/** A new account of a type with operations; gives its id. */
export async function reliefAccount(
  request: APIRequestContext,
  wrapper: 'ike' | 'ikze' | 'ppk' | 'oki',
  items: Item[],
  name = `Konto ${wrapper.toUpperCase()}`,
): Promise<number> {
  const r = await request.post('/api/investments/operations', {
    data: { newAccount: { name, broker: 'other', brokerName: 'Dom Maklerski', wrapper }, items },
  });
  expect(r.ok(), await r.text()).toBe(true);
  const p = await (await request.get('/api/investments/portfolio')).json();
  return p.accounts.find((a: { name: string }) => a.name === name).id;
}

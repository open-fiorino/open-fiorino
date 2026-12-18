import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, type Page } from '@playwright/test';
import { serial, writeXlsx } from '../apps/api/src/testing/xlsx';

type Cell = string | number | null;

/** A fresh account for every test; the browser is signed in too. */
export async function signUp(page: Page): Promise<void> {
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name: 'Test' },
  });
  expect(r.ok()).toBe(true);
}

export function xtbFile(
  rows: [type: string, symbol: string | null, time: string, amount: number, comment: string][],
  account = '1000001',
) {
  let id = 500;
  const cells: Cell[][] = rows.map(([type, symbol, time, amount, comment]) => [
    type,
    symbol,
    symbol,
    symbol && 'STOCK',
    serial(time),
    amount,
    String(++id),
    comment,
    'My Trades',
    null,
  ]);
  return {
    name: 'historia.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(
      writeXlsx({
        'Cash Operations': [
          ['Account number', account],
          ['Cash Operations'],
          [
            'Type',
            'Instrument',
            'Ticker',
            'Category',
            'Time',
            'Amount',
            'ID',
            'Comment',
            'Product',
            'Position ID',
          ],
          ...cells,
        ],
        'Open Positions': [
          ['Product', 'Metric', 'Amount', 'Currency'],
          ['My Trades', 'Value', 0, 'PLN'],
        ],
      }),
    ),
  };
}

export const upload = (request: APIRequestContext, file: ReturnType<typeof xtbFile>) =>
  request.post('/api/imports/xtb', { multipart: { file } });

export async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
}

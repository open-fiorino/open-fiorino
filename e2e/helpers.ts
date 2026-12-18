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

/** An invented mBank statement: [date, title, counterparty, amount] per row, newest first like the bank. */
export function mbankFile(
  rows: [date: string, title: string, counterparty: string, amount: number][],
  account = '11 1140 2004 0000 3002 0000 0001',
  name = 'mbank.csv',
) {
  const money = (x: number) => x.toFixed(2).replace('.', ',');
  const lines = [
    'mBank S.A. Bankowość Detaliczna;',
    '#Numer rachunku;',
    `${account};`,
    '#Waluta;',
    'PLN;',
    '#Data operacji;#Data księgowania;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji;',
    ...rows.map(([d, title, who, amount]) => `${d};${d};OPERACJA;${title};${who};;${money(amount)};;`),
  ];
  return { name, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\n') + '\n') };
}

export const uploadBank = (request: APIRequestContext, file: ReturnType<typeof mbankFile>) =>
  request.post('/api/bank/import', { multipart: { file } });

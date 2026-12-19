/**
 * Writes integrations/xtb/examples/cash.xlsx: an invented account in the layout of an xStation export,
 * with trades at real market prices. Needs the internet. Run: npm run sample -w api
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import type { Cell } from '../src/imports/sheets.js';
import { NbpRates, YahooPrices } from '../src/prices/sources.js';
import { toYahoo } from '../src/prices/symbols.js';
import { serial, writeXlsx } from '../src/testing/xlsx.js';

type Row = [date: string, symbol: string, name: string, side: 'BUY' | 'SELL', quantity: number];
const TRADES: Row[] = [
  ['2015-03-10', 'KGH.PL', 'KGHM', 'BUY', 30],
  ['2016-01-20', 'KGH.PL', 'KGHM', 'BUY', 40],
  ['2016-06-08', 'CDR.PL', 'CD Projekt', 'BUY', 120],
  ['2018-02-06', 'CDR.PL', 'CD Projekt', 'BUY', 20],
  ['2018-11-20', 'AAPL.US', 'Apple', 'BUY', 6],
  ['2020-03-16', 'KGH.PL', 'KGHM', 'BUY', 50],
  ['2020-03-18', 'VWCE.DE', 'Vanguard FTSE All-World', 'BUY', 40],
  ['2020-08-05', 'CDR.PL', 'CD Projekt', 'SELL', 60],
  ['2021-01-14', 'CDR.PL', 'CD Projekt', 'BUY', 30],
  ['2021-04-12', 'KGH.PL', 'KGHM', 'SELL', 60],
  ['2022-06-15', 'VWCE.DE', 'Vanguard FTSE All-World', 'BUY', 25],
  ['2022-10-12', 'PKO.PL', 'PKO BP', 'BUY', 150],
  ['2023-05-04', 'NVDA.US', 'NVIDIA', 'BUY', 5],
  ['2024-08-07', 'VWCE.DE', 'Vanguard FTSE All-World', 'BUY', 20],
  ['2025-04-08', 'VWCE.DE', 'Vanguard FTSE All-World', 'BUY', 25],
];
const DIVIDENDS: [string, string, string, number, number][] = [
  ['2015-07-09', 'KGH.PL', 'KGHM', 120, 22.8],
  ['2017-08-17', 'KGH.PL', 'KGHM', 35, 6.65],
  ['2023-08-22', 'PKO.PL', 'PKO BP', 192, 36.48],
  ['2024-08-21', 'PKO.PL', 'PKO BP', 388.5, 73.82],
];

const yahoo = new YahooPrices();
const nbp = new NbpRates();
const last = <T extends { date: string }>(list: T[], day: string) =>
  list.filter((x) => x.date <= day).at(-1)!;
const histories = new Map<string, NonNullable<Awaited<ReturnType<YahooPrices['history']>>>>();
for (const s of new Set(TRADES.map((t) => t[1])))
  histories.set(s, (await yahoo.history(toYahoo(s)!, '2015-01-01'))!);
const today = new Date().toISOString().slice(0, 10);
const rates = {
  USD: await nbp.rates('USD', '2015-01-01', today),
  EUR: await nbp.rates('EUR', '2015-01-01', today),
};

const header = [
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
];
const rows: { at: string; cells: Cell[] }[] = [];
let id = 100_000_000;
const add = (
  at: string,
  type: string,
  name: string | null,
  ticker: string | null,
  amount: number,
  comment: string,
) =>
  rows.push({
    at,
    cells: [
      type,
      name,
      ticker,
      name && 'Stock',
      serial(at),
      Math.round(amount * 100) / 100,
      String(++id),
      comment,
      'My Trades',
      null,
    ],
  });

for (const [date, symbol, name, side, quantity] of TRADES) {
  const h = histories.get(symbol)!;
  const factor = h.splits.filter((s) => s.date > date).reduce((f, s) => f * s.ratio, 1);
  const price = last(h.prices, date).close * factor;
  const rate = h.currency === 'PLN' ? 1 : last(rates[h.currency as 'USD' | 'EUR'], date).rate;
  const value = quantity * price * rate;
  if (side === 'BUY')
    add(`${date}T09:00:00`, 'Deposit', null, null, Math.ceil(value / 100) * 100, 'Wpłata przykładowa');
  add(
    `${date}T10:15:00`,
    side === 'BUY' ? 'Stock purchase' : 'Stock sell',
    name,
    symbol,
    side === 'BUY' ? -value : value,
    `${side === 'BUY' ? 'OPEN' : 'CLOSE'} BUY ${quantity} @ ${price.toFixed(symbol.endsWith('.PL') ? 2 : 4)}`,
  );
}
for (const [date, symbol, name, gross, tax] of DIVIDENDS) {
  add(`${date}T12:00:00`, 'Dividend', name, symbol, gross, `${symbol} PLN / SHR`);
  add(`${date}T12:00:00`, 'Withholding tax', name, symbol, -tax, `${symbol} PLN WHT 19%`);
}

rows.sort((a, b) => b.at.localeCompare(a.at));
const out = new URL('../../../integrations/xtb/examples/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(
  new URL('cash.xlsx', out),
  writeXlsx({
    'Closed Positions': [['Account number', 'DEMO0001'], ['Closed Positions']],
    'Cash Operations': [
      ['Account number', 'DEMO0001'],
      ['Cash Operations'],
      ['Date from (UTC)', serial('2015-01-01T00:00:00')],
      ['Date to (UTC)', serial('2025-12-31T00:00:00')],
      header,
      ...rows.map((r) => r.cells),
    ],
    'Open Positions': [
      ['Account number', 'DEMO0001'],
      ['Open Positions'],
      ['Product', 'Metric', 'Amount', 'Currency'],
      ['My Trades', 'Value', 0, 'PLN'],
    ],
  }),
);
console.log(`integrations/xtb/examples/cash.xlsx: ${rows.length} rows`);

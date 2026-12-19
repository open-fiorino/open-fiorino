import { describe, expect, it } from 'vitest';
import { serial, writeXlsx } from '../../../testing/xlsx.js';
import { type Cell, readSheets, type Sheets } from '../../sheets.js';
import { parseNumber, parseTime, parseTrade, parseXtb, XtbFormatError } from './xtb-parser.js';

const HEAD = [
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
const workbook = (rows: Cell[][], product = 'My Trades'): Sheets => ({
  'Closed Positions': [['Account number', '1234567'], ['Closed Positions']],
  'Cash Operations': [
    ['Account number', '1234567'],
    ['Cash Operations'],
    [],
    [],
    HEAD,
    ...rows.map((r) => [...r, product]),
    ['Total', null, null, null, null, 12.5],
  ],
  'Open Positions': [
    ['Product', 'Metric', 'Amount', 'Currency'],
    ['My Trades', 'Value', 100, 'PLN'],
  ],
});
const buy = (id: string, sym: string, t: string, q: string, price: number, amount: number): Cell[] => [
  'Stock purchase',
  sym,
  sym,
  'STOCK',
  serial(t),
  amount,
  id,
  `OPEN BUY ${q} @ ${price}`,
];

describe('parseXtb', () => {
  it('reads the 2026 workbook', () => {
    const file = writeXlsx(
      workbook([
        [
          'Stock sell',
          'CD Projekt',
          'CDR.PL',
          'STOCK',
          serial('2024-02-01T10:00:00'),
          260,
          '3',
          'CLOSE BUY 2 @ 130.00',
        ],
        [
          'Dividend',
          'CD Projekt',
          'CDR.PL',
          'STOCK',
          serial('2024-01-15T12:00:00'),
          10,
          '2',
          'CDR.PL PLN 1.0000/ SHR',
        ],
        [
          'Withholding tax',
          'CD Projekt',
          'CDR.PL',
          'STOCK',
          serial('2024-01-15T12:00:00'),
          -1.9,
          '4',
          'CDR.PL PLN WHT 19%',
        ],
        [
          'Stock purchase',
          'CD Projekt',
          'CDR.PL',
          'STOCK',
          serial('2024-01-02T09:30:15'),
          -1100,
          '1',
          'OPEN BUY 10 @ 110.00',
        ],
        ['Deposit', null, null, null, serial('2024-01-02T09:00:00'), 2000, '0', 'Blik deposit'],
      ]),
    );
    const r = parseXtb(readSheets(file), 'export.xlsx');
    expect(r).toMatchObject({ account: '1234567', currency: 'PLN', currencyGuessed: false, warnings: [] });
    expect(r.ops.map((o) => o.type)).toEqual(['deposit', 'buy', 'dividend', 'tax', 'sell']);
    expect(r.ops[1]).toMatchObject({
      externalId: '1',
      symbol: 'CDR.PL',
      name: 'CD Projekt',
      time: '2024-01-02T09:30:15',
      quantity: 10,
      price: 110,
      amount: -1100,
    });
  });

  it('reads the older CSV', () => {
    const csv = [
      'ID;Type;Time;Symbol;Comment;Amount',
      '2;Stocks/ETF sale;02.04.2024 11:42:37;ZAL.DE;CLOSE BUY 1 @ 26.280;26.28',
      '1;Stocks/ETF purchase;01.04.2024 10:21:47;ZAL.DE;OPEN BUY 1/3 @ 26.400;-26.4',
      '3;Free funds interests tax;07.05.2024 09:36:50;;Free-funds Interest Tax 2024-04;-2',
      '4;Profit/Loss (FX/CFD);22.07.2024 01:35:43;GBPUSD;Profit of position #1;0.13',
    ].join('\r\n');
    const r = parseXtb(readSheets(Buffer.from(csv)), 'account_7654321_eur.csv');
    expect(r.account).toBe('7654321');
    expect(r.currency).toBe('EUR');
    expect(r.ops.map((o) => [o.type, o.quantity])).toEqual([
      ['buy', 1],
      ['sell', 1],
      ['tax', null],
      ['cfd', null],
    ]);
  });

  it('reads an MHTML statement', () => {
    const row = (...c: string[]) => `<tr>${c.map((x) => `<td>${x}</td>`).join('')}</tr>`;
    const html = `<html><table><tr><td><table>${row('Name and surname', 'Account', 'Currency')}${row('Jan Kowalski', '12345678', 'PLN')}</table></td></tr></table>
      <table>${row('ID', 'Type', 'Time', 'Comment', 'Symbol', 'Amount')}${row('10', 'IKE Deposit', '27/09/2025 20:01:22', 'Transfer in', '', '615.00')}
      ${row('11', 'Stock purchase', '29/09/2025 15:31:21', 'OPEN BUY 1 @ 34.48', 'INTC.US', '-125.96')}${row('', 'Total', '', '', '', '0.75')}</table></html>`;
    const mhtml = `MIME-Version: 1.0\r\nContent-Type: multipart/related;\r\n\tboundary="b1"\r\n\r\n--b1\r\nContent-Type: text/html;\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(html).toString('base64')}\r\n--b1--`;
    const r = parseXtb(readSheets(Buffer.from(mhtml)), 'statement.mhtml');
    expect(r).toMatchObject({ account: '12345678', currency: 'PLN', wrapper: 'ike' });
    expect(r.ops.map((o) => o.type)).toEqual(['deposit', 'buy']);
  });

  it('adds the result from a separate close trade row to the sale', () => {
    const r = parseXtb(
      workbook([
        buy('1', 'INTC.US', '2025-09-29T15:31:21', '1', 34.48, -125.96),
        [
          'close trade',
          'Intel',
          'INTC.US',
          'STOCK',
          serial('2026-04-20T17:51:00'),
          108.77,
          '2',
          'Profit of position #1',
        ],
        [
          'Stock sale',
          'Intel',
          'INTC.US',
          'STOCK',
          serial('2026-04-20T17:51:00'),
          125.96,
          '3',
          'CLOSE BUY 1 @ 65.72',
        ],
      ]),
    );
    expect(r.ops.map((o) => [o.type, o.amount])).toEqual([
      ['buy', -125.96],
      ['sell', 234.73],
    ]);
  });

  it('does not count the result twice when the sale row holds full proceeds', () => {
    const r = parseXtb(
      workbook([
        buy('1', 'CDR.PL', '2025-01-02T10:00:00', '1', 100, -100),
        [
          'close trade',
          'x',
          'CDR.PL',
          'STOCK',
          serial('2025-02-03T10:00:00'),
          50,
          '2',
          'Profit of position #1',
        ],
        ['Stock sell', 'x', 'CDR.PL', 'STOCK', serial('2025-02-03T10:00:00'), 150, '3', 'CLOSE BUY 1 @ 150'],
      ]),
    );
    expect(r.ops.at(-1)!.amount).toBe(150);
  });

  it('reports what it does not understand', () => {
    const r = parseXtb(
      workbook([
        buy('1', 'CDR.PL', '2025-01-02T10:00:00', '1', 100, -100),
        ['Mystery', null, null, null, serial('2025-01-03T10:00:00'), 5, '2', '?'],
        ['Stock purchase', 'x', 'CDR.PL', 'STOCK', serial('2025-01-03T10:00:00'), -5, '3', 'garbled'],
      ]),
    );
    expect(r.warnings.join()).toContain('Mystery');
    expect(r.warnings.join()).toContain('garbled');
  });

  it('recognises IKZE from the product or file name', () => {
    const rows = [buy('1', 'CDR.PL', '2025-01-02T10:00:00', '1', 100, -100)];
    expect(parseXtb(workbook(rows, 'IKZE')).wrapper).toBe('ikze');
    expect(parseXtb(workbook(rows), 'IKE_123.xlsx').wrapper).toBe('ike');
    expect(parseXtb(workbook(rows), 'bike.xlsx').wrapper).toBeNull();
  });

  it('refuses a file without cash operations', () => {
    expect(() => parseXtb({ a: [['x', 'y']] })).toThrow(XtbFormatError);
  });
});

describe('cells', () => {
  it('parses numbers in both notations', () => {
    expect(['1 234,50', '1,234.50', '-0.5', '1.234,5', 7].map(parseNumber)).toEqual([
      1234.5, 1234.5, -0.5, 1234.5, 7,
    ]);
  });
  it('parses dates', () => {
    expect(parseTime('29/09/2025 15:31:21')).toBe('2025-09-29T15:31:21');
    expect(parseTime('2025-09-29 15:31')).toBe('2025-09-29T15:31:00');
    expect(parseTime(serial('2025-09-29T15:31:21'))).toBe('2025-09-29T15:31:21');
    expect(parseTime('31.02.2025')).toBeNull();
  });
  it('takes the executed part of an order', () => {
    expect(parseTrade('OPEN BUY 0.2301/2.2301 @ 10.485')).toEqual({
      side: 'buy',
      quantity: 0.2301,
      price: 10.485,
    });
  });

  it('reads the ticker inside the trade comment', () => {
    expect(parseTrade('OPEN BUY AAA.PL 2 @ 89.00')).toEqual({ side: 'buy', quantity: 2, price: 89 });
    expect(parseTrade('CLOSE BUY 11B.PL 3/7.5 @ 181.20')).toEqual({
      side: 'sell',
      quantity: 3,
      price: 181.2,
    });
    expect(parseTrade('OPEN BUY BBB.US 0.0871 @ 111.31')?.quantity).toBe(0.0871);
  });

  it('compares the shares with the open positions of the file', () => {
    const file = workbook([
      buy('1', 'AAA.PL', '2026-01-02T10:00:00', 'AAA.PL 2', 10, -20),
      buy('2', 'AAA.PL', '2026-01-03T10:00:00', 'AAA.PL 3', 10, -30),
    ]);
    const open = (n: number): Cell[][] => [
      ['Product', 'Instrument/Position', 'Ticker', 'Category', 'Type', 'Volume'],
      ['My Trades', 'Aaa', 'AAA.PL', 'STOCK', '', n],
      ['My Trades', '111', 'AAA.PL', '', 'BUY', 2],
    ];
    expect(parseXtb({ ...file, 'Open Positions': open(5) }).warnings).toEqual([]);
    expect(parseXtb({ ...file, 'Open Positions': open(6) }).warnings.join()).toContain('AAA.PL');
  });
});

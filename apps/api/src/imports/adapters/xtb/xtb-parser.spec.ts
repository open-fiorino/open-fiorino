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

describe('parseXtb edge cases', () => {
  const cash = (rows: Cell[][], extra: Sheets = {}): Sheets => ({
    'Cash Operations': [HEAD, ...rows],
    ...extra,
  });
  const row = (
    type: string,
    ticker: string | null,
    t: string,
    amount: Cell,
    comment: string,
    id: Cell = null,
  ) => [type, ticker, ticker, 'STOCK', serial(t), amount, id, comment];

  it('tells interest, swaps, fees, transfers and a tax named only in the comment apart', () => {
    const r = parseXtb(
      cash([
        row('Free funds interests', null, '2026-03-29T01:59:59', 0.42, 'Free-funds Interest 2026-03'),
        row('Swap', 'EURUSD', '2026-03-29T02:30:00', -0.15, 'Swap #1'),
        row('SEC fee', 'AAA.US', '2026-10-25T02:30:00', -0.01, 'SEC fee'),
        row('Transfer', null, '2026-10-25T23:59:59', -100, 'Out'),
        row('Transfer', null, '2026-12-31T23:59:59', 50, 'In'),
        row('Adjustment', 'AAA.US', '2027-01-01T00:00:00', -1.5, 'AAA.US USD WHT 15%'),
        row('Mystery', 'AAA.US', '2027-01-02T10:00:00', -20, 'OPEN BUY 2 @ 10'),
      ]),
      'eur.xlsx',
    );
    expect(r.ops.map((o) => [o.type, o.time, o.amount, o.quantity])).toEqual([
      ['interest', '2026-03-29T01:59:59', 0.42, null],
      ['cfd', '2026-03-29T02:30:00', -0.15, null],
      ['fee', '2026-10-25T02:30:00', -0.01, null],
      ['withdrawal', '2026-10-25T23:59:59', -100, null],
      ['deposit', '2026-12-31T23:59:59', 50, null],
      ['tax', '2027-01-01T00:00:00', -1.5, null],
      ['buy', '2027-01-02T10:00:00', -20, 2],
    ]);
    expect(r.warnings).toEqual([]);
  });

  it('warns about rows with an unreadable date or amount and skips totals and empty rows', () => {
    const r = parseXtb(
      cash([
        row('Deposit', null, '2026-01-02T10:00:00', '1 234,50', 'Blik'),
        ['Deposit', null, null, null, '31.02.2026 10:00', 5, null, 'x'],
        ['Deposit', null, null, null, serial('2026-01-03T10:00:00'), 'abc', null, 'y'],
        ['Total', null, null, null, 'n/a', 1234.5],
        ['Deposit', null, null, null, null, 5],
        ['Stock purchase', null, null, null, serial('2026-01-04T10:00:00'), -10, null, 'OPEN BUY 1 @ 10'],
        [],
      ]),
      'PLN.xlsx',
    );
    expect(r.ops.map((o) => o.amount)).toEqual([1234.5]);
    expect(r.warnings).toEqual([expect.stringContaining('wierszy: 3 (np. „Deposit”)')]);
  });

  it('gives rows without an id the same ids on every read, also for repeated rows', () => {
    const rows = [
      row('Deposit', null, '2026-01-02T10:00:00', 10, 'Blik'),
      row('Deposit', null, '2026-01-02T10:00:00', 10, 'Blik', ''),
      row('Deposit', null, '2026-01-02T10:00:00', 10, 'Blik', '  '),
      row('Deposit', null, '2026-01-02T10:00:00', 10, 'Blik', 77),
    ];
    const ids = parseXtb(cash(rows), 'pln.xlsx').ops.map((o) => o.externalId);
    expect(ids).toEqual([
      'row:2026-01-02T10:00:00||10|Blik|0',
      'row:2026-01-02T10:00:00||10|Blik|1',
      'row:2026-01-02T10:00:00||10|Blik|2',
      '77',
    ]);
    expect(parseXtb(cash(rows), 'pln.xlsx').ops.map((o) => o.externalId)).toEqual(ids);
  });

  it('refuses the right layout with no operations in it', () => {
    expect(() => parseXtb(cash([['Total', null, null, null, null, 0]]))).toThrow(
      /nie zawiera żadnych operacji/,
    );
  });

  it('guesses the account currency from what the shares cost', () => {
    const guess = (ticker: string, price: number, amount: number) =>
      parseXtb(
        cash([row('Stock purchase', ticker, '2026-01-05T10:00:00', amount, `OPEN BUY 10 @ ${price}`)]),
      );
    expect(
      [
        guess('AAA.PL', 100, -1000),
        guess('AAA.PL', 100, -260),
        guess('AAA.PL', 100, -235),
        guess('BBB.DE', 100, -4300),
        guess('BBB.DE', 100, -1100),
        guess('BBB.DE', 100, -1000),
        guess('CCC.US', 100, -3900),
        guess('CCC.US', 100, -1000),
        guess('CCC.US', 100, -920),
        guess('CCC.US', 100, -1050),
      ].map((f) => [f.currency, f.currencyGuessed]),
    ).toEqual([
      ['PLN', false],
      ['USD', false],
      ['EUR', false],
      ['PLN', false],
      ['USD', false],
      ['EUR', false],
      ['PLN', false],
      ['USD', false],
      ['EUR', false],
      ['EUR', false],
    ]);
  });

  it('takes the currency from the file name in any letter case before guessing', () => {
    const rows = [row('Stock purchase', 'ZAL.DE', '2026-01-05T10:00:00', -26.4, 'OPEN BUY 1 @ 26.40')];
    expect(parseXtb(cash(rows), 'account_7654321_usd_2026.xlsx')).toMatchObject({
      account: '7654321',
      currency: 'USD',
      currencyGuessed: false,
    });
    expect(parseXtb(cash(rows), 'USD.xlsx').currency).toBe('USD');
    expect(parseXtb(cash(rows), 'busdriver.xlsx').currency).toBe('EUR');
  });

  it('says when it cannot tell the currency and reads a Polish label instead of guessing', () => {
    const deposit = [row('Deposit', null, '2026-01-02T10:00:00', 10, 'Blik')];
    const unknown = parseXtb(cash(deposit), 'history.xlsx');
    expect(unknown).toMatchObject({ account: null, currency: 'PLN', currencyGuessed: true });
    expect(unknown.warnings).toEqual([expect.stringContaining('nie podaje waluty')]);
    const labelled = parseXtb(cash(deposit, { Info: [['Waluta', null], [], ['EUR']] }), 'history.xlsx');
    expect(labelled).toMatchObject({ currency: 'EUR', currencyGuessed: false, warnings: [] });
  });

  it('adds a close trade row to the sale when the purchase is not in the file', () => {
    const r = parseXtb(
      cash([
        row('close trade', 'AAA.PL', '2026-02-03T10:00:00', 20, 'Profit of position #1'),
        row('Stock sell', 'AAA.PL', '2026-02-03T10:00:00', 100, 'CLOSE BUY 1 @ 120'),
        row('close trade', 'BBB.PL', '2026-02-03T10:00:00', 5, 'Profit of position #2'),
      ]),
      'pln.xlsx',
    );
    expect(r.ops.map((o) => [o.type, o.symbol, o.amount])).toEqual([
      ['sell', 'AAA.PL', 120],
      ['cfd', 'BBB.PL', 5],
    ]);
  });

  it('names at most five tickers that differ from the open positions and counts sales', () => {
    const tickers = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((t) => `${t}${t}${t}.PL`);
    const rows = [
      ...tickers.map((t, i) =>
        row('Stock purchase', t, '2026-01-05T10:00:00', -10, `OPEN BUY 2 @ 5`, `b${i}`),
      ),
      row('Stock sale', 'AAA.PL', '2026-01-06T10:00:00', 5, 'CLOSE BUY 1 @ 5', 's'),
    ];
    const open = (head: string[]): Sheets => ({
      'Open Positions': [head, ['My Trades', 'Aaa', 'AAA.PL', 'STOCK', '', 1]],
    });
    const head = ['Product', 'Instrument/Position', 'Ticker', 'Category', 'Type', 'Volume'];
    const warning = parseXtb(cash(rows, open(head)), 'pln.xlsx').warnings;
    expect(warning).toEqual([expect.stringContaining('BBB.PL, CCC.PL, DDD.PL, EEE.PL, FFF.PL i inne')]);
    expect(warning[0]).not.toContain('AAA.PL');
    const noVolume = head.map((h) => (h === 'Volume' ? 'Size' : h));
    expect(parseXtb(cash(rows, open(noVolume)), 'pln.xlsx').warnings).toEqual([]);
  });
});

describe('parseTrade', () => {
  it('refuses comments that are not a trade or have no shares', () => {
    expect(parseTrade('OPEN BUY 0 @ 10')).toBeNull();
    expect(parseTrade('OPEN BUY . @ 10')).toBeNull();
    expect(parseTrade('Profit of position #1')).toBeNull();
    expect(parseTrade('close sell 1,000.5 @ 1,234.50')).toEqual({
      side: 'sell',
      quantity: 1000.5,
      price: 1234.5,
    });
  });
});

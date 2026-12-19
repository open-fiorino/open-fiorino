import { describe, expect, it } from 'vitest';
import { serial, writeXlsx } from '../../testing/xlsx.js';
import { BrokerFormatError, RawFile } from './adapter.js';
import { brokerGrid, parseMapped } from './mapped.js';

const CSV = `Moje operacje;;;;
Data;Rodzaj;Walor;Sztuk;Kurs;Kwota;Uwagi
2026-01-05;Kupno;PKN;10;62,50;-625,00;pierwszy
;;;;;;
2026-02-01;Dywidenda;PKN;;;12,30;
nie wiem;Kupno;PKN;1;1;-1;
2026-03-01;Wypłata;;;;-100;
`;
const MAPPING = { headerRows: 2, date: 0, type: 1, symbol: 2, quantity: 3, price: 4, amount: 5, comment: 6 };

describe('brokerGrid', () => {
  it('shows the top of a Windows-1250 CSV as text', () => {
    const bytes = Uint8Array.from(
      Array.from('Data;Opłata\n2026-01-05;1,5\n', (c) => (c === 'ł' ? 0xb3 : c.charCodeAt(0))),
    );
    expect(brokerGrid(new RawFile('a.csv', bytes))).toEqual([
      ['Data', 'Opłata'],
      ['2026-01-05', '1,5'],
    ]);
  });

  it('takes the first non-empty sheet, at most 15 rows and 12 columns', () => {
    const row = Array.from({ length: 20 }, (_, i) => i);
    const grid = brokerGrid(
      new RawFile('a.xlsx', writeXlsx({ Empty: [], Data: Array.from({ length: 30 }, () => row) })),
    );
    expect(grid).toHaveLength(15);
    expect(grid[0]).toEqual(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
  });

  it('shows nothing for a workbook with only empty sheets', () => {
    const file = new RawFile('a.xlsx', writeXlsx({ A: [], B: [[null, '  ']] }));
    expect(brokerGrid(file)).toEqual([]);
    expect(() => parseMapped(file, { headerRows: 0, date: 0, type: 1, amount: 2 })).toThrow(
      BrokerFormatError,
    );
  });
});

describe('parseMapped', () => {
  it('reads the columns the person pointed at', () => {
    const f = parseMapped(new RawFile('a.csv', new TextEncoder().encode(CSV)), MAPPING);
    expect(f).toMatchObject({ account: null, currency: 'PLN', currencyGuessed: true, wrapper: null });
    expect(f.ops.map((o) => [o.type, o.symbol, o.quantity, o.price, o.amount, o.comment])).toEqual([
      ['buy', 'PKN.PL', 10, 62.5, -625, 'pierwszy'],
      ['dividend', 'PKN.PL', null, null, 12.3, ''],
      ['withdrawal', null, null, null, -100, ''],
    ]);
    expect(f.warnings).toHaveLength(1);
    const again = parseMapped(new RawFile('a.csv', new TextEncoder().encode(CSV)), MAPPING);
    expect(again.ops.map((o) => o.externalId)).toEqual(f.ops.map((o) => o.externalId));
  });

  it('reads a workbook with dates as numbers', () => {
    const xlsx = writeXlsx({
      S: [
        ['When', 'What', 'Money'],
        [serial('2026-04-01T00:00:00'), 'Deposit', 50],
      ],
    });
    const f = parseMapped(new RawFile('a.xlsx', xlsx), { headerRows: 1, date: 0, type: 1, amount: 2 });
    expect(f.ops).toMatchObject([{ type: 'deposit', time: '2026-04-01T00:00:00', amount: 50 }]);
  });

  it('reads thousands separators, rounds to the grosz and keeps a commission on a sale a fee', () => {
    const csv = [
      'Data;Rodzaj;Walor;Ilość;Kwota',
      '2026-12-31;Sprzedaż;PKN;10;1 234,565',
      '2027-01-01;Prowizja od sprzedaży;PKN;;-4,99',
      '2027-01-01;Kupno;PKN;x;-1.000,00',
    ].join('\n');
    const f = parseMapped(new RawFile('a.csv', new TextEncoder().encode(csv)), {
      headerRows: 1,
      date: 0,
      type: 1,
      symbol: 2,
      quantity: 3,
      amount: 4,
    });
    expect(f.ops.map((o) => [o.type, o.time, o.quantity, o.price, o.amount])).toEqual([
      ['sell', '2026-12-31T00:00:00', 10, null, 1234.57],
      ['fee', '2027-01-01T00:00:00', null, null, -4.99],
      ['buy', '2027-01-01T00:00:00', null, null, -1000],
    ]);
    expect(f.warnings).toEqual([]);
  });

  it('refuses columns with nothing to read', () => {
    const file = new RawFile('a.csv', new TextEncoder().encode(CSV));
    expect(() => parseMapped(file, { ...MAPPING, date: 6 })).toThrow(BrokerFormatError);
  });
});

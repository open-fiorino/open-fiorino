import { describe, expect, it } from 'vitest';
import { serial, writeXlsx } from '../../../testing/xlsx.js';
import { BrokerFormatError, RawFile } from '../adapter.js';
import { xtb } from '../xtb/index.js';
import { bossa } from './index.js';

const PL = 'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ';
const CP1250 = [
  0xb9, 0xe6, 0xea, 0xb3, 0xf1, 0xf3, 0x9c, 0x9f, 0xbf, 0xa5, 0xc6, 0xca, 0xa3, 0xd1, 0xd3, 0x8c, 0x8f, 0xaf,
];
const cp1250 = (s: string) =>
  Uint8Array.from(Array.from(s, (ch) => CP1250[PL.indexOf(ch)] ?? ch.charCodeAt(0)));

const FINANCE = `Historia finansowa;
Rachunek:;00-00-123456;
;
data;tytuł operacji;papier;isin;ilość;cena;kwota;saldo
02.01.2026;Wpłata środków;;;;;10 000,00;10 000,00
05.01.2026;Kupno;ORLEN;PLPKN0000018;20;62,50;-1 250,00;8 750,00
05.01.2026;Prowizja od transakcji kupna;ORLEN;PLPKN0000018;;;-4,88;8 745,12
20.03.2026;Sprzedaż;ORLEN;PLPKN0000018;10;70,00;700,00;9 445,12
20.03.2026;Prowizja;ORLEN;PLPKN0000018;;;-3,00;9 442,12
15.07.2026;Dywidenda;ORLEN;PLPKN0000018;;;42,00;9 484,12
15.07.2026;Podatek od dywidendy;ORLEN;PLPKN0000018;;;-7,98;9 476,14
`;

const TRADES = `data;papier;isin;ilość;-;cena;wartość;prowizja;po prowizji;waluta
2026-01-05 10:01:02;CDPROJEKT;PLOPTTC00011;4;K;250,00;1000,00;3,90;1003,90;PLN
2026-02-10 14:30:00;CDPROJEKT;PLOPTTC00011;2;S;300,00;600,00;3,00;597,00;PLN
`;

const file = (text: string, name = 'historia.csv') => new RawFile(name, cp1250(text));

describe('bossa', () => {
  it('reads the cash history with its own commission rows', () => {
    const f = bossa.read(file(FINANCE));
    expect(f).toMatchObject({ account: '00-00-123456', currency: 'PLN', wrapper: null, warnings: [] });
    expect(f.ops.map((o) => [o.type, o.symbol, o.amount])).toEqual([
      ['deposit', null, 10000],
      ['buy', 'ORLEN.PL', -1250],
      ['fee', 'ORLEN.PL', -4.88],
      ['sell', 'ORLEN.PL', 700],
      ['fee', 'ORLEN.PL', -3],
      ['dividend', 'ORLEN.PL', 42],
      ['tax', 'ORLEN.PL', -7.98],
    ]);
    expect(f.ops[1]).toMatchObject({ time: '2026-01-05T00:00:00', quantity: 20, price: 62.5, name: 'ORLEN' });
  });

  it('splits the commission column of the securities history into a fee', () => {
    const f = bossa.read(file(TRADES, 'hisPW.csv'));
    expect(f.ops.map((o) => [o.type, o.symbol, o.quantity, o.price, o.amount])).toEqual([
      ['buy', 'CDPROJEKT.PL', 4, 250, -1000],
      ['fee', 'CDPROJEKT.PL', null, null, -3.9],
      ['sell', 'CDPROJEKT.PL', 2, 300, 600],
      ['fee', 'CDPROJEKT.PL', null, null, -3],
    ]);
    expect(f.ops[0].time).toBe('2026-01-05T10:01:02');
  });

  it('decodes Polish letters from Windows-1250', () => {
    const f = bossa.read(file(FINANCE));
    expect(f.ops.map((o) => o.rawType)).toContain('Sprzedaż');
    expect(f.ops[0].rawType).toBe('Wpłata środków');
  });

  it('gives the same ids when the same file comes again', () => {
    const ids = (t: string) => bossa.read(file(t)).ops.map((o) => o.externalId);
    const twice = FINANCE + '20.03.2026;Prowizja;ORLEN;PLPKN0000018;;;-3,00;9 439,12\n';
    expect(ids(FINANCE)).toEqual(ids(FINANCE));
    expect(new Set(ids(twice)).size).toBe(8);
    expect(new Set(ids(TRADES)).size).toBe(4);
  });

  it('says in which currency the price is, as foreign shares are listed in zloty', () => {
    const [buy, fee] = bossa.read(file(TRADES)).ops;
    expect(buy).toMatchObject({ price: expect.any(Number), priceCurrency: 'PLN' });
    expect(fee.type === 'fee' ? fee.priceCurrency : null).toBeFalsy();
  });

  it('uses an order number when the file has one', () => {
    const f = bossa.read(
      file(
        'data;operacja;walor;liczba;kurs;wartość;prowizja;nr zlecenia\n05.01.2026;Kupno;PKOBP;10;50,00;500,00;1,95;A-17\n',
      ),
    );
    expect(f.ops.map((o) => o.externalId)).toEqual(['A-17|buy', 'A-17|buy|fee']);
  });

  it('scores its own files and nothing else', () => {
    const xlsx = writeXlsx({
      'Cash Operations': [
        ['Type', 'Instrument', 'Ticker', 'Time', 'Amount', 'ID', 'Comment'],
        [
          'Stock purchase',
          'Orlen',
          'PKN.PL',
          serial('2026-01-05T10:00:00'),
          -625,
          '1',
          'OPEN BUY 10 @ 62.50',
        ],
      ],
    });
    const bank = file('#Data operacji;#Opis operacji;#Rachunek;#Kategoria;#Kwota;#Saldo po operacji;\n');
    expect(bossa.detect(file(FINANCE))).toBeGreaterThan(0);
    expect(bossa.detect(file(TRADES, 'hisPW.csv'))).toBeGreaterThan(0);
    expect(bossa.detect(new RawFile('xtb.xlsx', xlsx))).toBe(0);
    expect(bossa.detect(bank)).toBe(0);
    expect(bossa.detect(new RawFile('x.pdf', Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0xff])))).toBe(0);
    expect(xtb.detect(file(FINANCE))).toBe(0);
    expect(xtb.detect(file(TRADES))).toBe(0);
  });

  it('says what to export when the file is not a Bossa history', () => {
    expect(() => bossa.read(file('a;b;c\n1;2;3\n'))).toThrow(BrokerFormatError);
  });
});

import { describe, expect, it } from 'vitest';
import { serial, writeXlsx } from '../../../testing/xlsx.js';
import { BrokerFormatError, RawFile } from '../adapter.js';
import { xtb } from '../xtb/index.js';
import { parseBossa } from './bossa-parser.js';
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

  it('reads the financial history that keeps the security in words', () => {
    const text = `data;tytuł operacji;szczegóły;kwota
2026-06-22;Wykup obligacji ABC0626;;1 020,50
2026-06-10;Podatek od dywidendy FORESTX;;-3,80
2026-06-10;Wypłata dywidendy brutto FORESTX;;20,00
2026-05-04;Przelew z DM BOŚ;;-150,00
2026-03-20;Wypłata odsetek z tytułu obligacji ABC0626;;21,10
2026-03-03;Rozliczenie transakcji sprzedaży:;FOREST (PLPKN0000018) 4 x 60.00 PLN nr 000000000003;235,00
2026-03-02;Rozliczenie transakcji kupna:;FOREST (PLPKN0000018) 10 x 50.00 PLN nr 000000000002;-505,00
2026-03-02;Rozliczenie transakcji kupna:;ABC0626 (PLOPTTC00011) 10 x 101.00 PLN nr 000000000001;-1 017,30
2026-03-01;Przelew do DM BOŚ;;2 000,00
`;
    const f = bossa.read(file(text));
    expect(bossa.detect(file(text))).toBeGreaterThan(0.9);
    expect(bossa.detect(file('data;tytuł operacji;szczegóły;kwota\n2026-03-01;Zakupy;;-5\n'))).toBeLessThan(
      0.9,
    );
    expect(f.ops.map((o) => [o.type, o.symbol, o.quantity, o.price, o.amount])).toEqual([
      ['deposit', null, null, null, 2000],
      ['buy', 'FOREST.PL', 10, 50, -500],
      ['fee', 'FOREST.PL', null, null, -5],
      // Commission and accrued interest cannot be told apart in one amount.
      ['buy', 'ABC0626.PL', 10, 101, -1017.3],
      ['sell', 'FOREST.PL', 4, 60, 240],
      ['fee', 'FOREST.PL', null, null, -5],
      ['interest', 'ABC0626.PL', null, null, 21.1],
      ['withdrawal', null, null, null, -150],
      ['tax', 'FOREST.PL', null, null, -3.8],
      ['dividend', 'FOREST.PL', null, null, 20],
      ['sell', 'ABC0626.PL', null, null, 1020.5],
    ]);
    expect(f.ops.at(-1)).toMatchObject({ redemption: true, dayOnly: true });
    expect(f.warnings).toEqual([]);
    expect(new Set(f.ops.map((o) => o.externalId)).size).toBe(f.ops.length);
  });

  it('says what it could not read in the financial history', () => {
    const f = bossa.read(
      file(`data;tytuł operacji;szczegóły;kwota
;;;
2026-03-04;Wypłata dywidendy LAKE;;5
2026-03-03;Rozliczenie transakcji kupna:;bez szczegółów;-10
2026-03-03;Inna sprawa;;-1
2026-03-02;Rozliczenie transakcji kupna:;SAP (DE0007164600) 1 x 200.00 EUR nr 1;-870,00
2026-03-02;Przelew;;abc
Razem;;;1
`),
    );
    expect(f.ops.map((o) => [o.type, o.symbol, o.priceCurrency ?? null, o.amount])).toEqual([
      ['buy', 'SAP.DE', 'EUR', -870],
      ['other', null, null, -1],
      ['dividend', 'LAKE.PL', null, 5],
    ]);
    expect(f.warnings).toHaveLength(3);
  });

  it('turns a bond quoted in percent into the price of one bond', () => {
    const text = `data;papier;isin;ilość;-;cena;wartość;prowizja;po prowizji
02.03.2026 10:00:00;ABC0628;PLOPTTC00011;2;K;101,00;2030,00;5,00;2035,00
`;
    expect(ops(text)[0]).toEqual(['buy', 'ABC0628.PL', 2, 1010, -2030]);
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

  const ops = (t: string, name = 'historia.csv') =>
    bossa.read(file(t, name)).ops.map((o) => [o.type, o.symbol, o.quantity, o.price, o.amount]);

  it('takes the gross value from the net one or from shares times price', () => {
    const net = `data;papier;ilość;-;cena;prowizja;po prowizji
2026-01-05;CDPROJEKT;4;K;250,00;3,90;1 003,90
2026-02-10;CDPROJEKT;2;S;300,00;-3,00;597,00
`;
    expect(ops(net)).toEqual([
      ['buy', 'CDPROJEKT.PL', 4, 250, -1000],
      ['fee', 'CDPROJEKT.PL', null, null, -3.9],
      ['sell', 'CDPROJEKT.PL', 2, 300, 600],
      ['fee', 'CDPROJEKT.PL', null, null, -3],
    ]);
    const signedNet = net.replace('1 003,90', '-1 003,90');
    expect(ops(signedNet).slice(0, 2)).toEqual([
      ['buy', 'CDPROJEKT.PL', 4, 250, -1000],
      ['fee', 'CDPROJEKT.PL', null, null, -3.9],
    ]);
    const product = 'data;operacja;walor;liczba;kurs;wartość\n31.12.2026;Kupno;PKOBP;3;33,33;\n';
    expect(ops(product)).toEqual([['buy', 'PKOBP.PL', 3, 33.33, -99.99]]);
  });

  it('keeps the signs of a signed file and gives them to an unsigned one', () => {
    const body = (amounts: string[]) =>
      [
        'data;tytuł operacji;papier;kwota',
        ...[
          'Wypłata środków',
          'Przelew wychodzący',
          'Przelew przychodzący',
          'Odsetki',
          'Opłata za rachunek',
          'Dywidenda;PKOBP',
          'Zwrot',
          'Zwrot',
        ].map((t, i) => `0${i + 1}.01.2026;${t.includes(';') ? t : `${t};`};${amounts[i]}`),
      ].join('\n');
    const signed = bossa.read(file(body(['-500', '-10', '20', '1,23', '-5', '42', '-3', '3'])));
    expect(signed.ops.map((o) => [o.type, o.amount])).toEqual([
      ['withdrawal', -500],
      ['withdrawal', -10],
      ['deposit', 20],
      ['interest', 1.23],
      ['fee', -5],
      ['dividend', 42],
      ['other', -3],
      ['other', 3],
    ]);
    expect(signed.warnings).toEqual([expect.stringContaining('Nieznany rodzaj operacji „Zwrot” (2)')]);
    const unsigned = bossa.read(file(body(['500', '10', '20', '1,23', '5', '42', '3', '3'])));
    expect(unsigned.ops.map((o) => o.amount)).toEqual([-500, -10, 20, 1.23, -5, 42, 3, 3]);
  });

  it('reads the shares and price from the title when there are no columns for them', () => {
    const text = `data;tytuł operacji;papier;kwota;opis
05.01.2026;Kupno 1 000 szt. po 1 062,50;PKOBP;-1 062 500,00;
06.01.2026;Sprzedaż;PKOBP;1 250,00;zlecenie z 05.01.2026 20 szt.
07.01.2026;Kupno;PKOBP;-10,00;bez liczby sztuk
08.01.2026;Kupno 5 szt.;;-10,00;
09.01.2026;Kupno 0 szt.;PKOBP;-10,00;
`;
    const f = bossa.read(file(text));
    expect(f.ops.map((o) => [o.type, o.quantity, o.price, o.amount])).toEqual([
      ['buy', 1000, 1062.5, -1062500],
      ['sell', 20, 62.5, 1250],
    ]);
    expect(f.warnings).toEqual([expect.stringContaining('wierszy: 3 (np. „Kupno PKOBP”)')]);
  });

  it('skips empty rows and totals and reports rows it cannot read', () => {
    const text = `data;tytuł operacji;papier;kwota
;;;
Razem;;;1 000,00
Saldo końcowe;;;1 000,00
;Wpłata;;5,00
31.02.2026;Wpłata;;10,00
05.01.2026;Wpłata;;dziesięć
06.01.2026;;;abc
07.01.2026;Wpłata;;1 000,00
`;
    const f = bossa.read(file(text));
    expect(f.ops.map((o) => [o.time, o.amount])).toEqual([['2026-01-07T00:00:00', 1000]]);
    expect(f.warnings).toEqual([expect.stringContaining('wierszy: 3 (np. „Wpłata”)')]);
  });

  it('warns about amounts in other currencies and takes the market from the currency', () => {
    const text = `data;papier;ilość;-;cena;wartość;waluta
2026-01-05;SAP;1;K;200,00;200,00;eur
2026-01-06;CDPROJEKT;1;K;250,00;250,00;PLN
`;
    const f = bossa.read(file(text));
    expect(f.ops.map((o) => [o.symbol, o.amount])).toEqual([
      ['SAP.DE', -200],
      ['CDPROJEKT.PL', -250],
    ]);
    expect(f.warnings).toEqual([expect.stringContaining('w walucie EUR')]);
  });

  it('refuses a history with no operations', () => {
    expect(() => bossa.read(file('data;tytuł operacji;papier;kwota\n;;;\n'))).toThrow(/nie zawiera żadnych/);
  });

  it('recognises IKE and IKZE from the file name or the lines above the table', () => {
    const table = 'data;tytuł operacji;papier;kwota\n05.01.2026;Wpłata;;100\n';
    expect(bossa.read(file(table, 'bossa_IKZE.csv'))).toMatchObject({ wrapper: 'ikze', account: null });
    expect(bossa.read(file(`Rachunek IKE: 00-00-654321\n${table}`))).toMatchObject({
      wrapper: 'ike',
      account: '00-00-654321',
    });
    expect(bossa.read(file(table, 'bike.csv')).wrapper).toBeNull();
  });

  it('takes the account number, not a date of the period, from the lines above the table', () => {
    const top = 'Historia finansowa za okres 01-01-2026 - 31-12-2026;\nRachunek:;00-00-123456;\n';
    const f = bossa.read(file(`${top}data;tytuł operacji;papier;kwota\n05.01.2026;Wpłata;;100\n`));
    expect(f.account).toBe('00-00-123456');
  });

  it('gives each fill of one order its own id', () => {
    const f = bossa.read(
      file(
        'data;operacja;walor;liczba;kurs;wartość;prowizja;nr zlecenia\n' +
          '05.01.2026;Kupno;PKOBP;10;50,00;500,00;1,95;A-17\n' +
          '05.01.2026;Kupno;PKOBP;5;50,10;250,50;1,00;A-17\n',
      ),
    );
    expect(f.ops.map((o) => [o.externalId, o.amount])).toEqual([
      ['A-17|buy', -500],
      ['A-17|buy|fee', -1.95],
      ['A-17|buy|1', -250.5],
      ['A-17|buy|1|fee', -1],
    ]);
  });

  it('reads rows with empty cells from a workbook', () => {
    const rows = [
      ['Bossa', null],
      ['data', null, 'tytuł operacji', 'papier', 'kwota'],
      [serial('2026-10-25T23:59:59'), null, 'Wpłata', null, 100],
      [null, null, null, null, null],
    ];
    expect(parseBossa(rows).ops).toMatchObject([
      { type: 'deposit', time: '2026-10-25T23:59:59', amount: 100, symbol: null, isin: null },
    ]);
  });
});

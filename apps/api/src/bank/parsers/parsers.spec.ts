import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fold, parseDate } from './common.js';
import { detectSep, splitCsv } from './csv.js';
import { parseMt940 } from './mt940.js';
import {
  type ColumnMapping,
  decodeText,
  normalizeAccount,
  parseAmount,
  parseStatement,
  previewGrid,
  StatementFormatError,
} from './index.js';

const utf8 = (s: string) => new TextEncoder().encode(s);
const PL = 'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ';
const CP1250 = [
  0xb9, 0xe6, 0xea, 0xb3, 0xf1, 0xf3, 0x9c, 0x9f, 0xbf, 0xa5, 0xc6, 0xca, 0xa3, 0xd1, 0xd3, 0x8c, 0x8f, 0xaf,
];
const cp1250 = (s: string) =>
  Uint8Array.from(
    Array.from(s, (ch) => CP1250[PL.indexOf(ch)] ?? (ch.charCodeAt(0) < 128 ? ch.charCodeAt(0) : 0x3f)),
  );

const dates = (s: { rows: { date: string }[] }) => s.rows.map((r) => r.date);
const amounts = (s: { rows: { amount: number }[] }) => s.rows.map((r) => r.amount);

const MBANK = `mBank S.A. Bankowość Detaliczna;
Skrytka Pocztowa 2108;
;
#Za okres:;
01.12.2026;21.12.2026;
;
#Numer rachunku;
11 1140 2004 0000 3002 0000 0001;
;
#Waluta;
PLN;
;
#Data operacji;#Data księgowania;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Numer konta;#Kwota;#Saldo po operacji;
2026-12-20;2026-12-20;ZAKUP PRZY UŻYCIU KARTY;Sklep Przykład  Kraków;;;-87,45;2 412,55;
2026-12-15;2026-12-15;OPŁATA;Bilet miesięczny;;;-110,00;2 500,00;
2026-12-15;2026-12-15;OPŁATA;Bilet miesięczny;;;-110,00;2 610,00;
2026-13-40;2026-12-12;OPŁATA;Błędna data;;;-5,00;2 720,00;
2026-12-12;2026-12-12;BLOKADA ŚRODKÓW;Kawiarnia Przykład;;;;;
2026-12-10;2026-12-10;PRZELEW PRZYCHODZĄCY;Wynagrodzenie grudzień;Firma Przykład Sp. z o.o.;12 3456 7890 1234 5678 9012 3456;5 000,00 PLN;2 720,00;
2026-12-05;2026-12-05;PRZELEW WYCHODZĄCY;;Ola Nowak;98 7654 3210 9876 5432 1098 7654;-1 234,56;-2 280,00;
;;;;;;#Saldo końcowe;2 412,55;
`;

const PKO = `"Data operacji","Data waluty","Typ transakcji","Kwota","Waluta","Saldo po transakcji","Opis transakcji","","","",""
"2026-12-01","2026-12-01","Przelew z rachunku","-850.00","PLN","+4150.00","Rachunek odbiorcy: 12 3456 7890 1234 5678 9012 3456","Nazwa odbiorcy: Spółdzielnia Przykład","Tytuł: Czynsz 12/2026","",""
"2026-12-03","2026-12-02","Płatność kartą","-45.90","PLN","+4104.10","Numer karty: 425125******1234","Lokalizacja: Adres: Sklep Przykład Miasto: Warszawa Kraj: POLSKA","","",""
"2026-12-10","2026-12-10","Zlecenie stałe","-50.00","PLN","+4054.10","Rachunek odbiorcy: 98 7654 3210 9876 5432 1098 7654","Nazwa odbiorcy: Ola Nowak","Tytuł: Kieszonkowe","",""
"2026-12-10","2026-12-10","Zlecenie stałe","-50.00","PLN","+4004.10","Rachunek odbiorcy: 98 7654 3210 9876 5432 1098 7654","Nazwa odbiorcy: Ola Nowak","Tytuł: Kieszonkowe","",""
"2026-12-10","2026-12-10","Przelew na rachunek","+5000.00","PLN","+9004.10","Rachunek nadawcy: 12 3456 7890 1234 5678 9012 3456","Nazwa nadawcy: Firma Przykład Sp. z o.o.","Tytuł: Wynagrodzenie grudzień","",""
`;

const ING = `"Lista transakcji"
"Dokument nr 0123456/2026"
"Wygenerowano dnia: 2026-12-21"

"Data transakcji";"Data księgowania";"Dane kontrahenta";"Tytuł";"Nr rachunku";"Nazwa banku";"Szczegóły";"Nr transakcji";"Kwota transakcji (waluta rachunku)";"Waluta";"Kwota blokady/zwolnienie blokady";"Waluta";"Kwota płatności w walucie";"Waluta";"Konto";"Saldo po transakcji";"Waluta"
2026-12-20;;"Kawiarnia Przykład";"Blokada";;"";"";"";;;-20,00;PLN;;;"'11105010000000000000000001'";;
2026-12-19;2026-12-19;"Sklep Przykład  Gdańsk";"Zakupy spożywcze";;"";"";"202612190001";-87,45;PLN;;;;;"'11105010000000000000000001'";"3 912,55";PLN
2026-12-12;2026-12-12;"Ola Nowak";"Zwrot za bilety";"'98765432109876543210987654'";"Bank Przykład";"";"202612120002";-25,00;PLN;;;;;"'11105010000000000000000001'";"4 000,00";PLN
2026-12-12;2026-12-12;"Ola Nowak";"Zwrot za bilety";"'98765432109876543210987654'";"Bank Przykład";"";"202612120001";-25,00;PLN;;;;;"'11105010000000000000000001'";"4 025,00";PLN
2026-12-10;2026-12-10;"Firma Przykład Sp. z o.o.";"Wynagrodzenie grudzień";"'12345678901234567890123456'";"Bank Przykład";"";"202612100001";5 000,00;PLN;;;;;"'11105010000000000000000001'";"4 050,00";PLN
`;

/** Santander: first line is the account summary; amounts are quoted with a comma decimal. */
const SANTANDER = `01-12-2026,'12 1090 0000 0000 0000 0000 0001',Konto Przykład,PLN,"1000,00","3949,55",5,
02-12-2026,02-12-2026,Wynagrodzenie grudzień,'12 3456 7890 1234 5678 9012 3456',Firma Przykład Sp. z o.o.,"5000,00","6000,00",1,
05-12-2026,06-12-2026,Opłata za żłobek,'98 7654 3210 9876 5432 1098 7654',Żłobek Przykład,"-1500,00","4500,00",2,
08-12-2026,08-12-2026,Bilet,,Przewoźnik Przykład,"-250,00","4250,00",3,
08-12-2026,08-12-2026,Bilet,,Przewoźnik Przykład,"-250,00","4000,00",4,
10-12-2026,11-12-2026,Zakup kartą,,Sklep Przykład,"-50,45","3949,55",5,
`;

const PEKAO = `Data księgowania;Data waluty;Nadawca / Odbiorca;Adres nadawcy / odbiorcy;Rachunek źródłowy;Rachunek docelowy;Tytułem;Kwota operacji;Waluta;Numer referencyjny;Typ operacji;Kategoria
01.12.2026;01.12.2026;Firma Przykład Sp. z o.o.;ul. Przykładowa 1, Warszawa;12 3456 7890 1234 5678 9012 3456;11 1240 0000 0000 0000 0000 0001;Wynagrodzenie grudzień;5 000,00;PLN;REF001;PRZELEW PRZYCHODZĄCY;Wynagrodzenie
03.12.2026;03.12.2026;Ola Nowak;ul. Leśna 2, Łódź;11 1240 0000 0000 0000 0000 0001;98 7654 3210 9876 5432 1098 7654;Prezent świąteczny;-200,00;PLN;REF002;PRZELEW WYCHODZĄCY;Prezenty
05.12.2026;05.12.2026;Sklep Przykład;;11 1240 0000 0000 0000 0000 0001;;Zakupy;-30,00;PLN;REF003;TRANSAKCJA KARTĄ;Zakupy
05.12.2026;05.12.2026;Sklep Przykład;;11 1240 0000 0000 0000 0000 0001;;Zakupy;-30,00;PLN;REF004;TRANSAKCJA KARTĄ;Zakupy
`;

const MILLENNIUM = `"Numer rachunku/karty","Data transakcji","Data rozliczenia","Rodzaj transakcji","Na konto/Z konta","Odbiorca/Zleceniodawca","Opis","Obciążenia","Uznania","Saldo","Waluta"
"PL11116022020000000000000001","2026-12-15","2026-12-16","TRANSAKCJA KARTĄ PŁATNICZĄ","","Sklep Przykład","Zakupy świąteczne","-87.45","","4822.55","PLN"
"PL11116022020000000000000001","2026-12-08","2026-12-08","PRZELEW WYCHODZĄCY","PL98765432109876543210987654","Ola Nowak","Bilety","45.00","","4910.00","PLN"
"PL11116022020000000000000001","2026-12-08","2026-12-08","PRZELEW WYCHODZĄCY","PL98765432109876543210987654","Ola Nowak","Bilety","45.00","","4955.00","PLN"
"PL11116022020000000000000001","2026-12-02","2026-12-02","PRZELEW PRZYCHODZĄCY","PL12345678901234567890123456","Firma Przykład Sp. z o.o.","","","5000.00","5000.00","PLN"
`;

const MT940 = [
  ':20:ST261221',
  ':25:/PL11114020040000300200000001',
  ':28C:12/1',
  ':60F:C261130PLN1000,00',
  ':61:2612011201D850,00NTRFNONREF//REF1',
  ':86:020~00PRZELEW~20Czynsz 12/2026 dla Spół',
  '~21dzielni~32Spółdzielnia Przykł~33ad~3898765432109876543210987654',
  ':61:2612051205C5000,00NTRFNONREF',
  ':86:051~00PRZELEW~20Wynagrodzenie grudzień~27Firma Przykład~38PL12345678901234567890123456',
  ':61:261208D25,00NTRF',
  ':86:073~20Bilet~32Przewoźnik Przykład',
  ':61:261208D25,00NTRF',
  ':86:073~20Bilet~32Przewoźnik Przykład',
  ':61:261210D12,50NMSC',
  ':86:Opłata za kartę',
  'grudzień',
  ':62F:C261210PLN5087,50',
  '-',
].join('\r\n');

describe('parseStatement: banks', () => {
  it('reads mBank in windows-1250, newest first, with preamble and footer', () => {
    const s = parseStatement(cp1250(MBANK));
    expect(s).toMatchObject({ bank: 'mbank', bankName: 'mBank', format: 'csv', currency: 'PLN' });
    expect(s.account).toBe('11114020040000300200000001');
    expect(dates(s)).toEqual(['2026-12-05', '2026-12-10', '2026-12-15', '2026-12-15', '2026-12-20']);
    expect(s.rows.map((r) => r.balance)).toEqual([-2280, 2720, 2610, 2500, 2412.55]);
    expect(s.rows[1]).toEqual({
      date: '2026-12-10',
      amount: 5000,
      description: 'Wynagrodzenie grudzień',
      counterparty: 'Firma Przykład Sp. z o.o.',
      counterAccount: '12345678901234567890123456',
      balance: 2720,
    });
    expect(s.rows[0]).toMatchObject({ amount: -1234.56, description: 'PRZELEW WYCHODZĄCY' });
    expect(s.rows[4].description).toBe('Sklep Przykład Kraków');
    expect(s.closingBalance).toEqual({ amount: 2412.55, date: '2026-12-20' });
    expect(s.warnings).toEqual([
      'Pominięto 1 wiersz, którego nie da się odczytać. Sprawdź go w pliku i dopisz ręcznie.',
    ]);
  });

  it('reads PKO BP with the description spread over unnamed columns', () => {
    const s = parseStatement(utf8(PKO));
    expect(s).toMatchObject({
      bank: 'pko',
      bankName: 'PKO BP',
      account: null,
      currency: 'PLN',
      warnings: [],
    });
    expect(s.rows).toHaveLength(5);
    expect(s.rows[0]).toEqual({
      date: '2026-12-01',
      amount: -850,
      description: 'Czynsz 12/2026',
      counterparty: 'Spółdzielnia Przykład',
      counterAccount: '12345678901234567890123456',
      balance: 4150,
    });
    expect(s.rows[1]).toMatchObject({
      description: 'Płatność kartą Numer karty: 425125******1234',
      counterparty: 'Sklep Przykład',
      counterAccount: '',
    });
    expect(amounts(s)).toEqual([-850, -45.9, -50, -50, 5000]);
    expect(s.closingBalance).toEqual({ amount: 9004.1, date: '2026-12-10' });
  });

  it('reads ING, skipping blockades', () => {
    const s = parseStatement(utf8(ING));
    expect(s).toMatchObject({
      bank: 'ing',
      account: '11105010000000000000000001',
      currency: 'PLN',
      warnings: [],
    });
    expect(dates(s)).toEqual(['2026-12-10', '2026-12-12', '2026-12-12', '2026-12-19']);
    expect(s.rows.map((r) => r.balance)).toEqual([4050, 4025, 4000, 3912.55]);
    expect(s.rows[1]).toEqual({
      date: '2026-12-12',
      amount: -25,
      description: 'Zwrot za bilety',
      counterparty: 'Ola Nowak',
      counterAccount: '98765432109876543210987654',
      balance: 4025,
    });
    expect(s.rows[3].counterparty).toBe('Sklep Przykład Gdańsk');
    expect(s.closingBalance).toEqual({ amount: 3912.55, date: '2026-12-19' });
  });

  it('reads Santander without a header', () => {
    const s = parseStatement(utf8(SANTANDER));
    expect(s).toMatchObject({ bank: 'santander', account: '12109000000000000000000001', currency: 'PLN' });
    expect(amounts(s)).toEqual([5000, -1500, -250, -250, -50.45]);
    expect(s.rows[1]).toEqual({
      date: '2026-12-05',
      amount: -1500,
      description: 'Opłata za żłobek',
      counterparty: 'Żłobek Przykład',
      counterAccount: '98765432109876543210987654',
      balance: 4500,
    });
    expect(s.closingBalance).toEqual({ amount: 3949.55, date: '2026-12-10' });
  });

  it('reads Pekao and picks the counter account by direction', () => {
    const s = parseStatement(utf8(PEKAO));
    expect(s).toMatchObject({ bank: 'pekao', account: '11124000000000000000000001', currency: 'PLN' });
    expect(s.rows).toHaveLength(4);
    expect(s.rows[0].counterAccount).toBe('12345678901234567890123456');
    expect(s.rows[1]).toEqual({
      date: '2026-12-03',
      amount: -200,
      description: 'Prezent świąteczny',
      counterparty: 'Ola Nowak',
      counterAccount: '98765432109876543210987654',
      balance: null,
    });
    expect(amounts(s)).toEqual([5000, -200, -30, -30]);
    expect(s.closingBalance).toBeNull();
  });

  it('reads Millennium with separate debit and credit columns', () => {
    const s = parseStatement(utf8(MILLENNIUM));
    expect(s).toMatchObject({ bank: 'millennium', account: '11116022020000000000000001', currency: 'PLN' });
    expect(amounts(s)).toEqual([5000, -45, -45, -87.45]);
    expect(s.rows[0]).toEqual({
      date: '2026-12-02',
      amount: 5000,
      description: 'PRZELEW PRZYCHODZĄCY',
      counterparty: 'Firma Przykład Sp. z o.o.',
      counterAccount: '12345678901234567890123456',
      balance: 5000,
    });
    expect(s.rows.map((r) => r.balance)).toEqual([5000, 4955, 4910, 4822.55]);
    expect(s.closingBalance).toEqual({ amount: 4822.55, date: '2026-12-15' });
  });

  it('reads MT940 with structured :86: details', () => {
    const s = parseStatement(utf8(MT940));
    expect(s).toMatchObject({ bank: 'mt940', format: 'mt940', account: '11114020040000300200000001' });
    expect(s.currency).toBe('PLN');
    expect(amounts(s)).toEqual([-850, 5000, -25, -25, -12.5]);
    expect(s.rows[0]).toEqual({
      date: '2026-12-01',
      amount: -850,
      description: 'Czynsz 12/2026 dla Spółdzielni',
      counterparty: 'Spółdzielnia Przykład',
      counterAccount: '98765432109876543210987654',
      balance: null,
    });
    expect(s.rows[1]).toMatchObject({
      counterparty: 'Firma Przykład',
      counterAccount: '12345678901234567890123456',
    });
    expect(s.rows[2]).toEqual(s.rows[3]);
    expect(s.rows[4].description).toBe('Opłata za kartę grudzień');
    expect(s.closingBalance).toEqual({ amount: 5087.5, date: '2026-12-10' });
  });
});

describe('parseStatement: manual mapping and errors', () => {
  it('uses a DMY mapping with a comma decimal', () => {
    const csv =
      'Data;Kwota;Opis;Kto;Saldo\n02.12.2026;1 000,00;Zwrot;Ola Nowak;1 100,00\n01.12.2026;-12,50;Kawa;Kawiarnia;100,00\n';
    const m: ColumnMapping = {
      headerRows: 1,
      date: 0,
      amount: 1,
      description: 2,
      counterparty: 3,
      balance: 4,
      dateFormat: 'DMY',
      decimal: ',',
    };
    const s = parseStatement(utf8(csv), m);
    expect(s).toMatchObject({ bank: 'custom', bankName: 'Inny bank', account: null, currency: 'PLN' });
    expect(s.rows).toEqual([
      {
        date: '2026-12-01',
        amount: -12.5,
        description: 'Kawa',
        counterparty: 'Kawiarnia',
        counterAccount: '',
        balance: 100,
      },
      {
        date: '2026-12-02',
        amount: 1000,
        description: 'Zwrot',
        counterparty: 'Ola Nowak',
        counterAccount: '',
        balance: 1100,
      },
    ]);
    expect(s.closingBalance).toEqual({ amount: 1100, date: '2026-12-02' });
  });

  it('uses a YMD mapping with a dot decimal', () => {
    const csv = 'date,amount,memo\n2026-12-01,-12.50,Kawa\n2026-12-02,"1,000.00",Zwrot\n';
    const s = parseStatement(utf8(csv), {
      headerRows: 1,
      date: 0,
      amount: 1,
      description: 2,
      dateFormat: 'YMD',
      decimal: '.',
    });
    expect(amounts(s)).toEqual([-12.5, 1000]);
    expect(s.rows[0]).toMatchObject({ counterparty: '', balance: null });
    expect(s.closingBalance).toBeNull();
  });

  it('asks for manual mapping when the layout is unknown', () => {
    const run = () => parseStatement(utf8('a;b;c\n1;2;3\n'));
    expect(run).toThrow(StatementFormatError);
    expect(run).toThrow('Nie rozpoznaję układu tego pliku. Wskaż kolumny ręcznie.');
    try {
      run();
    } catch (e) {
      expect((e as StatementFormatError).unknownLayout).toBe(true);
    }
  });

  it('rejects files without operations', () => {
    for (const buf of [new Uint8Array(0), utf8(PKO.split('\n')[0])]) {
      try {
        parseStatement(buf);
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(StatementFormatError);
        expect((e as StatementFormatError).message).toBe('W pliku nie ma żadnych operacji.');
        expect((e as StatementFormatError).unknownLayout).toBe(false);
      }
    }
  });
});

describe('helpers', () => {
  it('decodes UTF-8 with a BOM and windows-1250', () => {
    expect(decodeText(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8('Łódź')]))).toBe('Łódź');
    expect(decodeText(cp1250('Zażółć gęślą jaźń'))).toBe('Zażółć gęślą jaźń');
  });

  it('parses amounts', () => {
    expect(parseAmount('-87,45')).toBe(-87.45);
    expect(parseAmount('−87,45')).toBe(-87.45);
    expect(parseAmount('-1 234,56 PLN')).toBe(-1234.56);
    expect(parseAmount('1 234,56')).toBe(1234.56);
    expect(parseAmount('1.234,56')).toBe(1234.56);
    expect(parseAmount('1 234.56')).toBe(1234.56);
    expect(parseAmount('1,234.56')).toBe(1234.56);
    expect(parseAmount('+12,00')).toBe(12);
    expect(parseAmount('1.234', ',')).toBe(1234);
    expect(parseAmount('0,005')).toBe(0.01);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });

  it('folds labels in linear time', () => {
    const start = performance.now();
    expect(fold(`a${' "'.repeat(30_000)}a`)).toBe(`a${' "'.repeat(30_000)}a`);
    expect(performance.now() - start).toBeLessThan(200);
    expect(fold(` '#Data  Operacji" `)).toBe('data operacji');
    expect(fold('"Kwota" "')).toBe('kwota');
  });

  it('normalizes account numbers', () => {
    expect(normalizeAccount('PL11 1140 2004 0000 3002 0000 0001')).toBe('11114020040000300200000001');
    expect(normalizeAccount("'11114020040000300200000001'")).toBe('11114020040000300200000001');
    expect(normalizeAccount('/PL11114020040000300200000001')).toBe('11114020040000300200000001');
    expect(normalizeAccount('12 34')).toBe('');
    expect(normalizeAccount('')).toBe('');
  });

  it('previews the first rows split by the detected separator', () => {
    const grid = previewGrid(cp1250(MBANK));
    expect(grid).toHaveLength(12);
    expect(grid[6]).toEqual(['#Numer rachunku']);
    expect(previewGrid(utf8(ING), 6)[4].slice(0, 3)).toEqual([
      'Data transakcji',
      'Data księgowania',
      'Dane kontrahenta',
    ]);
    expect(previewGrid(utf8(SANTANDER), 2)[1][5]).toBe('5000,00');
  });
});

const mapping = (over: Partial<ColumnMapping> = {}): ColumnMapping => ({
  headerRows: 0,
  date: 0,
  amount: 1,
  description: 2,
  dateFormat: 'YMD',
  decimal: ',',
  ...over,
});

const failure = (run: () => unknown) => {
  try {
    run();
  } catch (e) {
    return e as StatementFormatError;
  }
  throw new Error('expected a StatementFormatError');
};

describe('parseAmount: edge cases', () => {
  it('never returns a negative zero', () => {
    expect(Object.is(parseAmount('-0,00'), 0)).toBe(true);
    expect(Object.is(parseAmount('-0,001'), 0)).toBe(true);
  });

  it('reads thousands separators of every kind', () => {
    expect(parseAmount('1 234,56')).toBe(1234.56);
    expect(parseAmount('1 234,56')).toBe(1234.56);
    expect(parseAmount("1'234.56")).toBe(1234.56);
    expect(parseAmount('1,234,567')).toBe(1234567);
    expect(parseAmount('1.234.567,89')).toBe(1234567.89);
    expect(parseAmount('–12,30')).toBe(-12.3);
  });

  it('follows the given decimal mark over the guess', () => {
    expect(parseAmount('1,234', '.')).toBe(1234);
    expect(parseAmount('1,5', ',')).toBe(1.5);
    expect(parseAmount('1.5', ',')).toBe(15);
  });

  it('reads a currency code on either side', () => {
    expect(parseAmount('EUR 12,50')).toBe(12.5);
    expect(parseAmount('-12,50 eur')).toBe(-12.5);
  });

  it('reads a bare decimal part and a trailing mark', () => {
    expect(parseAmount(',5')).toBe(0.5);
    expect(parseAmount('12,')).toBe(12);
  });

  it('rounds to the grosz without float noise', () => {
    expect(parseAmount('0,30000000000000004')).toBe(0.3);
    expect(parseAmount('2,675')).toBe(2.68);
  });

  it('rejects text that is not a number', () => {
    expect(parseAmount('1-2')).toBeNull();
    expect(parseAmount('--5')).toBeNull();
    expect(parseAmount('12 zł')).toBeNull();
    expect(parseAmount('(12,00)')).toBeNull();
    expect(parseAmount('   ')).toBeNull();
  });
});

describe('parseDate', () => {
  it('reads both orders and pads single digits', () => {
    expect(parseDate('2026-3-1')).toBe('2026-03-01');
    expect(parseDate('1.3.2026')).toBe('2026-03-01');
    expect(parseDate('2026/12/31 23:59')).toBe('2026-12-31');
    expect(parseDate(' 01-01-2027 ')).toBe('2027-01-01');
  });

  it('keeps the calendar day across the DST changes', () => {
    expect(parseDate('29.03.2026')).toBe('2026-03-29');
    expect(parseDate('2026-10-25')).toBe('2026-10-25');
  });

  it('accepts a leap day only in a leap year', () => {
    expect(parseDate('29.02.2028')).toBe('2028-02-29');
    expect(parseDate('2026-02-29')).toBeNull();
    expect(parseDate('31.04.2026')).toBeNull();
    expect(parseDate('2026-13-01')).toBeNull();
  });

  it('sticks to the given order', () => {
    expect(parseDate('01.03.2026', 'YMD')).toBeNull();
    expect(parseDate('2026-03-01', 'DMY')).toBeNull();
    expect(parseDate('2026-03-01', 'YMD')).toBe('2026-03-01');
  });

  it('rejects text that is not a date', () => {
    expect(parseDate('')).toBeNull();
    expect(parseDate('wczoraj')).toBeNull();
    expect(parseDate('26-03-01')).toBeNull();
  });
});

describe('splitCsv and detectSep', () => {
  it('unescapes doubled quotes and keeps separators and newlines inside quotes', () => {
    expect(splitCsv('"Sklep ""Przykład""";"a;b"\r\n"x\ny";2', ';')).toEqual([
      ['Sklep "Przykład"', 'a;b'],
      ['x\ny', '2'],
    ]);
  });

  it('drops trailing empty cells but keeps one cell on a blank line', () => {
    expect(splitCsv('a;b;;\n;;\n', ';')).toEqual([['a', 'b'], ['']]);
    expect(splitCsv('', ';')).toEqual([]);
  });

  it('keeps a quote that is not at the start of a cell', () => {
    expect(splitCsv('5" ekran;1', ';')).toEqual([['5" ekran', '1']]);
  });

  it('picks the separator of the widest typical row', () => {
    expect(detectSep('a\tb\tc\n1\t2\t3\n')).toBe('\t');
    expect(detectSep('a,b,c\n"1,5",2,3\n')).toBe(',');
    expect(detectSep('Wyciąg\n\na;b;c\n1;2;3\n4;5;6\n')).toBe(';');
  });

  it('falls back to a semicolon for empty text', () => {
    expect(detectSep('')).toBe(';');
    expect(detectSep('\n\n')).toBe(';');
  });
});

describe('parseMt940: edge cases', () => {
  const mt = (...lines: string[]) => parseMt940([':20:ST1', ...lines, '-}'].join('\n'));

  it('signs a debit closing balance and reads the currency', () => {
    const s = mt(
      ':25:/PL11114020040000300200000001',
      ':60F:C261130EUR10,00',
      ':61:261201D20,00NTRF',
      ':62F:D261201EUR10,00',
    );
    expect(s.currency).toBe('EUR');
    expect(s.closingBalance).toEqual({ amount: -10, date: '2026-12-01' });
    expect(s.rows[0].amount).toBe(-20);
  });

  it('signs reversals against their original direction', () => {
    const s = mt(
      ':61:261201RC15,00NTRF',
      ':61:261202RD7,50NTRF',
      ':61:261203C0,10NTRF',
      ':61:261204C0,20NTRF',
    );
    expect(amounts(s)).toEqual([-15, 7.5, 0.1, 0.2]);
  });

  it('dates entries over the year turn by their value date', () => {
    const s = mt(':61:2612311231D1,00NTRF', ':61:2701020102C2,00NTRF');
    expect(dates(s)).toEqual(['2026-12-31', '2027-01-02']);
  });

  it('defaults to PLN and no account when the header fields cannot be read', () => {
    const s = mt(':25:brak', ':60F:?', ':61:261201C1,00NTRF', ':62F:?');
    expect(s).toMatchObject({ account: null, currency: 'PLN', closingBalance: null });
  });

  it('keeps the first account and the first opening currency', () => {
    const s = mt(
      ':25:/PL11114020040000300200000001',
      ':60M:C261130EUR1,00',
      ':25:/PL22114020040000300200000002',
      ':60F:C261130USD1,00',
      ':61:261201C1,00NTRF',
    );
    expect(s).toMatchObject({ account: '11114020040000300200000001', currency: 'EUR' });
  });

  it('warns about entries it cannot read', () => {
    const s = mt(':61:261201C1,00NTRF', ':61:26120XC1,00', ':61:261340C1,00NTRF');
    expect(s.rows).toHaveLength(1);
    expect(s.warnings).toEqual([
      'Pominięto 2 wiersze, których nie da się odczytać. Sprawdź je w pliku i dopisz ręcznie.',
    ]);
  });

  it('uses the ~00 text when there is no title and ignores details without an entry', () => {
    const s = mt(':86:~20Osierocony', ':61:261201C1,00NTRF', ':86:~00PRZELEW~32Ola', ':28C:1', ':86:~20Inny');
    expect(s.rows[0]).toMatchObject({ description: 'PRZELEW', counterparty: 'Ola', counterAccount: '' });
  });

  it('reads details marked with < or ^', () => {
    expect(mt(':61:261201C1,00NTRF', ':86:<20Czynsz<27Ola').rows[0]).toMatchObject({
      description: 'Czynsz',
      counterparty: 'Ola',
    });
    expect(
      mt(':61:261201C1,00NTRF', ':86:^20Czynsz^xx^38PL12345678901234567890123456').rows[0],
    ).toMatchObject({
      description: 'Czynsz',
      counterAccount: '12345678901234567890123456',
    });
  });
});

describe('parseStatement: layout edge cases', () => {
  const MBANK_HEAD = '#Data operacji;#Data księgowania;#Opis operacji;#Tytuł;#Nadawca/Odbiorca;#Kwota;';

  it('reads mBank without preamble, account or balance columns', () => {
    const s = parseStatement(
      utf8(
        `${MBANK_HEAD}\n2026-12-31;2027-01-02;OPŁATA;;;-0,10;\n2027-01-01;2027-01-02;OPŁATA;Noc;;-0,20;\n`,
      ),
    );
    expect(s).toMatchObject({ account: null, currency: 'PLN', closingBalance: null });
    expect(s.rows).toEqual([
      {
        date: '2026-12-31',
        amount: -0.1,
        description: 'OPŁATA',
        counterparty: '',
        counterAccount: '',
        balance: null,
      },
      {
        date: '2027-01-01',
        amount: -0.2,
        description: 'Noc',
        counterparty: '',
        counterAccount: '',
        balance: null,
      },
    ]);
  });

  it('reads the mBank currency and keeps PLN for a value that is not a code', () => {
    const eur = parseStatement(utf8(`#Waluta;\nEUR;\n${MBANK_HEAD}\n2026-12-01;;X;;;1,00;\n`));
    expect(eur.currency).toBe('EUR');
    const odd = parseStatement(utf8(`#Waluta;\nzłoty;\n${MBANK_HEAD}\n2026-12-01;;X;;;1,00;\n`));
    expect(odd.currency).toBe('PLN');
  });

  const ING_HEAD =
    'Data transakcji;Dane kontrahenta;Tytuł;Nr rachunku;Szczegóły;Kwota transakcji (waluta rachunku);Waluta';

  it('reads ING details when the title is empty and the currency next to the amount', () => {
    const s = parseStatement(utf8(`${ING_HEAD}\n2026-12-01;Ola;;;Wpłata gotówki;"1 000,00";EUR\n`));
    expect(s).toMatchObject({ account: null, currency: 'EUR' });
    expect(s.rows[0]).toMatchObject({ description: 'Wpłata gotówki', amount: 1000 });
  });

  it('treats ING rows without any valid date as no operations', () => {
    const e = failure(() => parseStatement(utf8(`${ING_HEAD}\n2026-02-30;Ola;X;;;1,00;PLN\n`)));
    expect(e).toBeInstanceOf(StatementFormatError);
    expect(e.message).toBe('W pliku nie ma żadnych operacji.');
  });

  const PEKAO_HEAD =
    'Data księgowania;Nadawca / Odbiorca;Rachunek źródłowy;Rachunek docelowy;Tytułem;Kwota operacji;Waluta;Typ operacji';

  it('takes the Pekao account from the first readable row, outgoing or not', () => {
    const s = parseStatement(
      utf8(
        `${PEKAO_HEAD}\n01.12.2026;Ola;11 1240 0000 0000 0000 0000 0001;98 7654 3210 9876 5432 1098 7654;;-20,00;EUR;OPŁATA\n02.12.2026;Ola;;;Zły;abc;EUR;X\n`,
      ),
    );
    expect(s).toMatchObject({ account: '11124000000000000000000001', currency: 'EUR' });
    expect(s.rows[0]).toMatchObject({
      description: 'OPŁATA',
      counterAccount: '98765432109876543210987654',
    });
    expect(s.warnings).toHaveLength(1);
  });

  it('reads the whole Pekao example: transfers, cards, BLIK and loan repayments', () => {
    const s = parseStatement(
      readFileSync(join(import.meta.dirname, '../../../../../integrations/pekao/examples/account.csv')),
    );
    expect(s).toMatchObject({ bank: 'pekao', account: '11124000000000000000000001', warnings: [] });
    expect(amounts(s)).toEqual([-645.83, -710.83, 7200, -780, -4.4, 45, -129.99, -18.5, -1025, -2363.54]);
    expect(s.rows[7]).toMatchObject({
      description: 'TRANSAKCJA KARTĄ PŁATNICZĄ',
      counterparty: 'KAWIARNIA PRZYKŁAD WARSZAWA',
    });
    expect(s.rows[3]!.counterAccount).toBe('12345678901234567890123456');
  });

  it('names a Pekao card payment by its kind, not by the masked number of the card', () => {
    const s = parseStatement(
      utf8(
        `${PEKAO_HEAD}\n03.12.2026;KAWIARNIA PRZYKŁAD;'11 1240 0000 0000 0000 0000 0001;;'400000******0000;-12,50;PLN;TRANSAKCJA KARTĄ PŁATNICZĄ\n10.12.2026;;'11124000000000000000000001;;Rata 3;-1 025,00;PLN;SPŁATA KREDYTU\n`,
      ),
    );
    expect(s.account).toBe('11124000000000000000000001');
    expect(s.rows).toMatchObject([
      { description: 'TRANSAKCJA KARTĄ PŁATNICZĄ', counterparty: 'KAWIARNIA PRZYKŁAD', amount: -12.5 },
      { description: 'Rata 3', amount: -1025 },
    ]);
  });

  it('skips Pekao rows with unreadable amounts when looking for the account', () => {
    const s = parseStatement(
      utf8(
        `${PEKAO_HEAD}\n01.12.2026;Ola;;;Zły;?;PLN;X\n02.12.2026;Ola;12 3456 7890 1234 5678 9012 3456;11 1240 0000 0000 0000 0000 0001;Zwrot;5,00;PLN;X\n`,
      ),
    );
    expect(s.account).toBe('11124000000000000000000001');
    expect(s.rows[0].counterAccount).toBe('12345678901234567890123456');
  });

  it('gives no Pekao account when no amount can be read', () => {
    const e = failure(() => parseStatement(utf8(`${PEKAO_HEAD}\n01.12.2026;Ola;;;Zły;?;PLN;X\n`)));
    expect(e.message).toBe('W pliku nie ma żadnych operacji.');
  });

  const MILL_HEAD = 'Numer rachunku/karty,Data transakcji,Opis,Obciążenia,Uznania,Saldo,Waluta';

  it('drops Millennium rows without amounts, warns about unreadable ones and skips footers', () => {
    const s = parseStatement(
      utf8(
        `${MILL_HEAD}\nPL11116022020000000000000001,2026-12-01,Blokada,,,100.00,PLN\nPL11116022020000000000000001,2026-12-02,Zły,abc,,100.00,PLN\nPL11116022020000000000000001,2026-12-03,Zły,,x,100.00,PLN\nPL11116022020000000000000001,2026-12-04,Zwrot,-10.00,10.10,100.10,PLN\nSuma\n`,
      ),
    );
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0]).toMatchObject({ amount: 0.1, balance: 100.1 });
    expect(s.warnings).toEqual([
      'Pominięto 2 wiersze, których nie da się odczytać. Sprawdź je w pliku i dopisz ręcznie.',
    ]);
  });

  it('rejects a Millennium file with only the header', () => {
    expect(failure(() => parseStatement(utf8(`${MILL_HEAD}\n`))).message).toBe(
      'W pliku nie ma żadnych operacji.',
    );
  });

  const SANT_INFO = '01-12-2026,\'12 1090 0000 0000 0000 0000 0001\',Konto,EUR,"0,00","0,00",2,';

  it('reads the Santander booking date when the operation date is wrong and drops short rows', () => {
    const s = parseStatement(
      utf8(
        `${SANT_INFO}\n31-12-2026,31-12-2026,A,,Ola,"-1,00","1,00",1,\n32-12-2026,02-01-2027,B,,Ola,"2,00","3,00",2,\n2 operacje\n`,
      ),
    );
    expect(s.currency).toBe('EUR');
    expect(dates(s)).toEqual(['2026-12-31', '2027-01-02']);
    expect(s.warnings).toEqual([]);
    expect(s.closingBalance).toEqual({ amount: 3, date: '2027-01-02' });
  });

  it('does not take a file with an account line and other dates for Santander', () => {
    const e = failure(() =>
      parseStatement(utf8(`${SANT_INFO}\n2026-12-31,2026-12-31,A,,Ola,"-1,00","1,00",1,\n`)),
    );
    expect(e.unknownLayout).toBe(true);
    expect(failure(() => parseStatement(utf8(`${SANT_INFO}\n`))).unknownLayout).toBe(true);
  });
});

describe('parseStatement: manual mapping edge cases', () => {
  it('warns about rows with an amount but no date and counts them in Polish', () => {
    const rows = [
      '2026-12-05;1,00;A',
      ';2,00;B',
      'x;3,00;C',
      '2026-12-01;4,00;D',
      '2026-02-29;5,00;E',
      ';;',
      '2026-12-03;6,00;F',
    ];
    const s = parseStatement(utf8(rows.join('\n')), mapping());
    expect(dates(s)).toEqual(['2026-12-01', '2026-12-03', '2026-12-05']);
    expect(s.warnings).toEqual([
      'Pominięto 3 wiersze, których nie da się odczytać. Sprawdź je w pliku i dopisz ręcznie.',
    ]);
  });

  it('uses the many-form for five and more unreadable rows', () => {
    const bad = Array.from({ length: 5 }, () => 'zły;1,00;X');
    const s = parseStatement(utf8(['2026-12-01;1,00;A', ...bad].join('\n')), mapping());
    expect(s.warnings[0]).toBe(
      'Pominięto 5 wierszy, których nie da się odczytać. Sprawdź je w pliku i dopisz ręcznie.',
    );
  });

  it('keeps the file order of same-day rows, newest-first files included', () => {
    const asc = parseStatement(utf8('2026-12-01;1,00;A\n2026-12-01;2,00;B\n2026-12-02;3,00;C'), mapping());
    expect(asc.rows.map((r) => r.description)).toEqual(['A', 'B', 'C']);
    const desc = parseStatement(utf8('2026-12-02;3,00;C\n2026-12-01;2,00;B\n2026-12-01;1,00;A'), mapping());
    expect(desc.rows.map((r) => r.description)).toEqual(['A', 'B', 'C']);
  });

  it('adds amounts with a dot decimal and thousands commas exactly', () => {
    const s = parseStatement(utf8('2026-12-01;"1,000.10"\n2026-12-01;0.20\n'), mapping({ decimal: '.' }));
    expect(amounts(s)).toEqual([1000.1, 0.2]);
  });
});

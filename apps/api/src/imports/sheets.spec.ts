import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { writeXlsx } from '../testing/xlsx.js';
import { readCsv, readSheets, readXlsx } from './sheets.js';

/** A one-sheet workbook whose files are changed by `edit` before zipping. */
const workbook = (edit: (files: Record<string, string>) => void) => {
  const files = Object.fromEntries(
    Object.entries(unzipSync(writeXlsx({ s: [['x']] }))).map(([k, v]) => [k, strFromU8(v)]),
  );
  edit(files);
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
};
const sheetData = (rows: string) => (files: Record<string, string>) => {
  files['xl/worksheets/sheet1.xml'] = files['xl/worksheets/sheet1.xml'].replace(
    /<sheetData>.*<\/sheetData>/,
    `<sheetData>${rows}</sheetData>`,
  );
};

describe('readXlsx', () => {
  it('reads cells by their reference', () => {
    expect(readXlsx(workbook(sheetData('<row><c r="C1"><v>5</v></c></row>')))).toEqual({
      s: [[null, null, 5]],
    });
  });

  it('refuses cells far to the right instead of filling the row up to them', () => {
    expect(() => readXlsx(writeXlsx({ s: [[...Array<null>(299).fill(null), 'x']] }))).toThrow(
      /za dużo kolumn/,
    );
    expect(() => readXlsx(workbook(sheetData('<row><c r="ZZZZZZ1"><v>1</v></c></row>')))).toThrow(
      /za dużo kolumn/,
    );
    expect(readXlsx(workbook(sheetData('<row><c r="A1"><v>1</v></c><c r="XFD1"/></row>')))).toEqual({
      s: [[1]],
    });
  });

  it('refuses too much XML', () => {
    const big = `<row><c r="A1" t="inlineStr"><is><t>${'x'.repeat(25 * 1024 * 1024)}</t></is></c></row>`;
    expect(() => readXlsx(workbook(sheetData(big)))).toThrow(/za duży/);
  });

  it('refuses too many rows', () => {
    expect(() => readXlsx(workbook(sheetData('<row/>'.repeat(200_001))))).toThrow(/za dużo wierszy/);
  });

  it('refuses too many sheets', () => {
    const many = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`s${i}`, [['x']]]));
    expect(() => readXlsx(writeXlsx(many))).toThrow(/za dużo arkuszy/);
  });

  it('reads shared, rich, formula, date and empty cells', () => {
    const file = workbook((f) => {
      f['xl/sharedStrings.xml'] =
        '<sst><si><t>Ola</t></si><si><r><t>Ala </t></r><r><t xml:space="preserve">ma </t></r><r><rPr/></r></si><si><t xml:space="preserve"></t></si></sst>';
      sheetData(
        '<row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>9</v></c>' +
          '<c t="str"><v>0012</v></c><c t="d"><v>2026-03-29T02:30:00</v></c><c t="inlineStr"/><c><v/></c>' +
          '<c r="J1"><v x="1">-1234.565</v></c></row>',
      )(f);
    });
    expect(readXlsx(file)).toEqual({
      s: [['Ola', 'Ala ma ', '', '', '0012', '2026-03-29T02:30:00', '', null, null, -1234.565]],
    });
  });

  it('finds sheets by absolute targets and leaves a sheet without a target empty', () => {
    const file = workbook((f) => {
      f['xl/_rels/workbook.xml.rels'] = f['xl/_rels/workbook.xml.rels'].replace(
        'Target="worksheets/',
        'Target="/xl/worksheets/',
      );
      f['xl/workbook.xml'] = f['xl/workbook.xml'].replace(
        /(<sheet .*?\/>)/,
        '$1<sheet name="lost" sheetId="2" r:id="rId9"/>',
      );
    });
    expect(readXlsx(file)).toEqual({ s: [['x']], lost: [] });
  });

  it('reads a sheet listed many times only once', () => {
    const file = workbook((f) => {
      f['xl/workbook.xml'] = f['xl/workbook.xml'].replace(
        /<sheet .*\/>/,
        Array.from({ length: 5 }, (_, i) => `<sheet name="s${i}" sheetId="${i + 1}" r:id="rId1"/>`).join(''),
      );
    });
    expect(readXlsx(file)).toEqual({ s0: [['x']] });
  });
});

describe('readCsv', () => {
  it('keeps quotes a bank left inside a text as they are', () => {
    const rows = readCsv(
      'a;b;c\n1;" Apteka "Pod Sosną"  POL ";x\n2;"Meble" Sp. z o.o.;y\n3;"Jan ""Janek"" K." ;"z"\n',
    );
    expect(rows.slice(1)).toEqual([
      ['1', ' Apteka "Pod Sosną"  POL ', 'x'],
      ['2', '"Meble" Sp. z o.o.', 'y'],
      ['3', 'Jan "Janek" K. ', 'z'],
    ]);
  });
  it('reads a file parted by lines', () => {
    expect(readCsv('a|b|c\n1|2,5|3\n')[1]).toEqual(['1', '2,5', '3']);
  });
  it('picks the separator from the first line and keeps decimal commas in quotes', () => {
    expect(readCsv('﻿Data,Kwota\r\n2026-01-05,"-1 234,50"\r\n')).toEqual([
      ['Data', 'Kwota'],
      ['2026-01-05', '-1 234,50'],
    ]);
    expect(readCsv('a\tb\tc;d\n1\t2\t3;4')).toEqual([
      ['a', 'b', 'c;d'],
      ['1', '2', '3;4'],
    ]);
    expect(readCsv('a;b,c\n1;2,3')).toEqual([
      ['a', 'b,c'],
      ['1', '2,3'],
    ]);
  });

  it('reads doubled quotes, line breaks in quotes and a last line without a break', () => {
    expect(readCsv('a;b\n"Ola ""O""";"x\ny"\nz;')).toEqual([
      ['a', 'b'],
      ['Ola "O"', 'x\ny'],
      ['z', ''],
    ]);
    expect(readCsv('a;b"c"\n')).toEqual([['a', 'b"c"']]);
  });

  it('reads nothing from an empty file', () => {
    expect(readCsv('')).toEqual([]);
    expect(readCsv('﻿')).toEqual([]);
  });
});

describe('readSheets', () => {
  const bytes = (s: string, encoding: BufferEncoding = 'utf8') => new Uint8Array(Buffer.from(s, encoding));
  const html = '<table><tr><th>Kwota</th></tr><tr><td> 1&nbsp;234,50\n zł </td></tr></table>';

  it('tells a workbook, an old workbook, HTML and CSV apart', () => {
    expect(readSheets(writeXlsx({ s: [['x']] }))).toEqual({ s: [['x']] });
    expect(() => readSheets(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0]))).toThrow(/stary format .xls/);
    expect(readSheets(bytes(`<!DOCTYPE html><html>${html}</html>`))).toEqual({
      html: [['Kwota'], ['1 234,50 zł']],
    });
    expect(readSheets(bytes('a;b\n1;2\n'))).toEqual({
      csv: [
        ['a', 'b'],
        ['1', '2'],
      ],
    });
  });

  const mhtml = (encoding: string, body: string) =>
    bytes(
      `MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="b1"\r\n\r\n--b1\r\nno headers here\r\n` +
        `--b1\r\nContent-Type: image/png\r\n\r\nxx\r\n` +
        `--b1\r\nContent-Type: text/html; charset=utf-8\r\n${encoding}\r\n\r\n${body}\r\n--b1--`,
      'latin1',
    );

  it('reads the HTML part of MHTML in each transfer encoding', () => {
    const quoted = '<table><tr><td>Op=C5=82ata</td><td>=\r\n-4,99</td></tr></table>';
    expect(readSheets(mhtml('Content-Transfer-Encoding: quoted-printable', quoted))).toEqual({
      html: [['Opłata', '-4,99']],
    });
    const eight = Buffer.from('<table><tr><td>Opłata</td></tr></table>').toString('latin1');
    expect(readSheets(mhtml('Content-Transfer-Encoding: 8bit', eight))).toEqual({ html: [['Opłata']] });
    expect(readSheets(mhtml('', eight))).toEqual({ html: [['Opłata']] });
  });

  it('reads rows of nested tables once', () => {
    const nested = `<html><table><tr><td><table><tr><td>Ola</td></tr></table></td></tr></table></html>`;
    expect(readSheets(bytes(nested))).toEqual({ html: [['Ola']] });
  });
});

import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { writeXlsx } from '../testing/xlsx.js';
import { readXlsx } from './sheets.js';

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

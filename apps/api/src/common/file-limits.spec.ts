import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { writeXlsx } from '../testing/xlsx.js';
import { checkFile, MAX_CELLS, MAX_ROWS, MAX_TAGS } from './file-limits.js';

const refused = (data: Uint8Array | string) => {
  const bytes = typeof data === 'string' ? strToU8(data) : data;
  expect(() => checkFile(bytes)).toThrow('Pobierz krótszy okres');
};
const fine = (data: Uint8Array | string) =>
  expect(() => checkFile(typeof data === 'string' ? strToU8(data) : data)).not.toThrow();

describe('checkFile', () => {
  it('refuses a CSV or MT940 file with too many rows', () => {
    refused('2026-01-01;1,00;x\n'.repeat(MAX_ROWS + 1));
    refused(`:20:A\n${':61:2612011201D1,00NTRF\n'.repeat(MAX_ROWS)}`);
  });
  it('refuses a CSV file with too many cells, whatever parts them', () => {
    for (const separator of [';', ',', '\t', '|']) refused(separator.repeat(MAX_CELLS + 1));
    refused(`${';'.repeat(9)}\n`.repeat(MAX_CELLS / 9));
  });
  it('refuses HTML and XML with too many tags', () => {
    refused(`<html><table>${'<tr><td>1'.repeat(MAX_TAGS / 2)}`);
    refused(`<?xml version="1.0"?>${'<a/>'.repeat(MAX_TAGS)}`);
    refused(`${' '.repeat(5000)}<FlexQueryResponse>${'<a/>'.repeat(MAX_TAGS)}`);
  });
  it('refuses a workbook with too many cells or too large inside, however small the file', () => {
    const rows = Array.from({ length: 13_000 }, () => Array.from({ length: 20 }, () => 1));
    refused(writeXlsx({ A: rows }));
    refused(zipSync({ 'xl/worksheets/sheet1.xml': new Uint8Array(21 * 1024 * 1024) }));
    // Many parts within the limit each, over it together.
    const part = strToU8('<a/>'.repeat(MAX_TAGS / 2 + 1));
    refused(zipSync({ 'xl/a.xml': part, 'xl/b.xml': part }));
  });
  it('lets a long history through, and leaves a broken archive to its reader', () => {
    fine('2026-01-01;1,00;opis;kto;numer;saldo;x;y\n'.repeat(40_000));
    fine(writeXlsx({ A: Array.from({ length: 10_000 }, () => ['2026-01-01', 'zakup', 'ABC', 1, 2]) }));
    fine(new Uint8Array([0x50, 0x4b, 1, 2, 3]));
    fine('');
  });
});

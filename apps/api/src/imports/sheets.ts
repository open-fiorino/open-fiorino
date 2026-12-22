import { XMLParser } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';
import { parse as parseHtml } from 'node-html-parser';
import { tr } from '../i18n/texts.js';

import type { Cell, Sheets } from '@openfiorino/integrations';

export type { Cell, Sheets };

const MAX_UNZIPPED = 20 * 1024 * 1024;
const MAX_SHEETS = 50;
const MAX_COLUMNS = 256;
const MAX_ROWS = 200_000;
const arr = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  parseTagValue: false,
  trimValues: false,
  removeNSPrefix: true,
});

interface XlsxCell {
  '@r'?: string;
  '@t'?: string;
  v?: string | { '#text'?: string };
  is?: TextNode;
}
interface TextNode {
  t?: string | { '#text'?: string };
  r?: TextNode | TextNode[];
}
const textOf = (n: TextNode | undefined): string => {
  if (!n) return '';
  const own = typeof n.t === 'object' ? (n.t['#text'] ?? '') : (n.t ?? '');
  return own + arr(n.r).map(textOf).join('');
};

const colIndex = (ref: string): number => {
  let n = 0;
  for (const ch of ref) {
    if (ch < 'A' || ch > 'Z') break;
    n = n * 26 + ch.charCodeAt(0) - 64;
  }
  return n - 1;
};

export function readXlsx(buf: Uint8Array): Sheets {
  let total = 0;
  const files = unzipSync(buf, {
    filter: (f) => {
      if (!/^xl\/(workbook|sharedStrings|worksheets\/[^/]+|_rels\/workbook)\.xml(\.rels)?$/i.test(f.name)) {
        return false;
      }
      total += f.originalSize;
      if (total > MAX_UNZIPPED) {
        throw new Error(tr('imports.unpackedTooLarge'));
      }
      return true;
    },
  });
  const doc = (name: string) => (files[name] ? xml.parse(strFromU8(files[name])) : undefined);
  const strings = arr<TextNode>(doc('xl/sharedStrings.xml')?.sst?.si).map(textOf);
  const rels = new Map(
    arr<Record<string, string>>(doc('xl/_rels/workbook.xml.rels')?.Relationships?.Relationship).map((r) => [
      r['@Id'],
      r['@Target'].replace(/^\/?(xl\/)?/, 'xl/'),
    ]),
  );
  const list = arr<Record<string, string>>(doc('xl/workbook.xml')?.workbook?.sheets?.sheet);
  if (list.length > MAX_SHEETS) {
    throw new Error(tr('imports.tooManySheets'));
  }
  const out: Sheets = {};
  const read = new Set<string>();
  let rowCount = 0;
  for (const s of list) {
    const target = rels.get(s['@id']) ?? '';
    if (read.has(target)) continue;
    read.add(target);
    const sheetRows = arr<{ c?: XlsxCell | XlsxCell[] }>(doc(target)?.worksheet?.sheetData?.row);
    rowCount += sheetRows.length;
    if (rowCount > MAX_ROWS) {
      throw new Error(tr('imports.tooManyRows'));
    }
    const rows: Cell[][] = [];
    for (const r of sheetRows) {
      const row: Cell[] = [];
      for (const c of arr(r.c)) {
        const i = c['@r'] ? colIndex(c['@r']) : row.length;
        const v = typeof c.v === 'object' ? c.v?.['#text'] : c.v;
        const t = c['@t'];
        const value: Cell =
          t === 's'
            ? (strings[Number(v)] ?? '')
            : t === 'inlineStr'
              ? textOf(c.is)
              : v === undefined || v === ''
                ? null
                : t === 'str' || t === 'd'
                  ? String(v)
                  : Number(v);
        if (i >= MAX_COLUMNS) {
          if (value === null) continue;
          throw new Error(tr('imports.tooManyColumns'));
        }
        while (row.length < i) row.push(null);
        row[i] = value;
      }
      rows.push(row);
    }
    out[s['@name']] = rows;
  }
  return out;
}

const SEPARATORS = [';', '\t', ',', '|'];

/** Cells of a text file; `separator` is told by the first line unless given. */
export function readCsv(text: string, separator?: string): string[][] {
  const src = text.replace(/^\ufeff/, '');
  const first = src.slice(0, src.search(/\r?\n|$/));
  const sep =
    separator ?? SEPARATORS.reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const rows: string[][] = [];
  let row: string[] = [];
  // A cell is cut out of the text in pieces: adding character by character keeps every step in memory.
  let cell = '';
  let from = 0;
  let quoted = false;
  /** Opened with a quote that closed before the end: some banks leave quotes inside a text as they are. */
  let loose = false;
  const take = (to: number) => {
    const whole = cell + src.slice(from, to);
    cell = '';
    from = to + 1;
    if (!loose) return whole;
    loose = false;
    const trimmed = whole.trimEnd();
    return trimmed.endsWith('"') ? trimmed.slice(0, -1) : `"${whole}`;
  };
  const endsHere = (at: number) => {
    let i = at;
    while (src[i] === ' ' || src[i] === '\r') i++;
    return i >= src.length || src[i] === '\n' || src[i] === sep;
  };
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch !== '"') continue;
      const doubled = src[i + 1] === '"';
      cell += src.slice(from, doubled ? i + 1 : i);
      from = i + (doubled ? 2 : 1);
      if (doubled) i++;
      else {
        quoted = false;
        if (!endsHere(i + 1)) {
          cell += '"';
          loose = true;
        }
      }
    } else if (ch === '"' && !cell && !src.slice(from, i).trim()) {
      quoted = true;
      from = i + 1;
    } else if (ch === sep) row.push(take(i));
    else if (ch === '\n') {
      row.push(take(i).replace(/\r$/, ''));
      rows.push(row);
      row = [];
    }
  }
  if (cell || from < src.length || row.length) rows.push([...row, take(src.length)]);
  return rows;
}

/** Statements saved as MHTML or HTML: every table row that holds no nested table. */
function readHtml(buf: Uint8Array): Cell[][] {
  const raw = Buffer.from(buf).toString('latin1');
  let html = Buffer.from(buf).toString('utf8');
  const boundary = /boundary="?([^"\r\n;]+)"?/i.exec(raw)?.[1];
  for (const part of boundary ? raw.split(`--${boundary}`) : []) {
    const cut = part.search(/\r?\n\r?\n/);
    if (cut < 0) continue;
    const head = part.slice(0, cut).toLowerCase();
    if (!head.includes('text/html')) continue;
    const body = part.slice(cut).trim();
    html = head.includes('base64')
      ? Buffer.from(body, 'base64').toString('utf8')
      : head.includes('quoted-printable')
        ? Buffer.from(
            body
              .replace(/=\r?\n/g, '')
              .replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))),
            'latin1',
          ).toString('utf8')
        : Buffer.from(body, 'latin1').toString('utf8');
    break;
  }
  return parseHtml(html)
    .querySelectorAll('tr')
    .filter((tr) => !tr.querySelector('table'))
    .map((tr) =>
      tr.querySelectorAll('td,th').map((td) =>
        td.text
          .replace(/&nbsp;| /g, ' ')
          .replace(/\s+/g, ' ')
          .trim(),
      ),
    );
}

export function readSheets(buf: Uint8Array): Sheets {
  if (buf[0] === 0x50 && buf[1] === 0x4b) return readXlsx(buf);
  if (buf[0] === 0xd0 && buf[1] === 0xcf) {
    throw new Error(tr('imports.oldXls'));
  }
  const head = Buffer.from(buf.subarray(0, 4000)).toString('latin1');
  if (/mime-version|<html|<table|<!doctype html/i.test(head)) return { html: readHtml(buf) };
  return { csv: readCsv(Buffer.from(buf).toString('utf8')) };
}

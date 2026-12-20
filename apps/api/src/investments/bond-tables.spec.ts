import { afterEach, describe, expect, it, vi } from 'vitest';
import { PublicBondTables, rateOfLetter, rateOfTable } from './bond-tables.js';

const table = (series: string, period: number, rate: string) =>
  `TABELA ODSETKOWA\nNABYTYCH W DNIACH OD 2016-10-01 DO 2016-10-31\nOprocentowanie w bieżącym okresie: ${rate}%\nOkres odsetkowy: ${period}\n${series}\nWarszawa`;
const wanted = { series: 'ROD1028', period: 11, from: '2026-10-01' };

describe('rate of a table', () => {
  it('is read only from the table of the right series and period', () => {
    expect(rateOfTable(table('ROD1028', 11, '5,40'), wanted)).toBe(5.4);
    expect(rateOfTable(table('ROD1029', 11, '5,40'), wanted)).toBeNull();
    expect(rateOfTable(table('ROD1028', 1, '5,40'), wanted)).toBeNull();
    expect(rateOfTable(table('ROD1028', 11, '54,00'), wanted)).toBeNull();
    expect(rateOfTable('', wanted)).toBeNull();
  });

  it('comes from the issue letter for OTS, when the letter is really of that series', () => {
    const letter = (s: string) =>
      `o nazwie skróconej\n ${s}, zwane dalej. Oprocentowanie obligacji jest stałe i wynosi 2,00% w stosunku`;
    expect(rateOfLetter(letter('OTS0327'), 'OTS0327')).toBe(2);
    expect(rateOfLetter(letter('POS0419'), 'OTS0327')).toBeNull();
  });
});

describe('PublicBondTables', () => {
  afterEach(() => vi.unstubAllGlobals());

  const site = (files: Record<string, unknown>) => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      asked.push(url.replace('https://www.obligacjeskarbowe.pl', ''));
      expect(init.redirect).toBe('error');
      const body = files[asked.at(-1)!];
      if (body === undefined) return new Response('', { status: 404 });
      return new Response(typeof body === 'string' ? body : JSON.stringify(body));
    });
    return asked;
  };
  const LIST = '/api/modules/treasury-bond-table-filter-options';
  const reader = () =>
    new PublicBondTables(0, async (data) => ({ kind: 'text', text: new TextDecoder().decode(data) }));
  const list = [{ name: 'ROD1028', tables: [{ id: 7, label: '2026-10-01 -> 2027-10-01' }] }];

  it('asks for the wanted tables alone', async () => {
    const asked = site({
      [LIST]: list,
      '/api/modules/treasury-bond-table-search?table_id=7': { file_url: '/api/public/ab-12.pdf' },
      '/api/public/ab-12.pdf': table('ROD1028', 11, '5,40'),
    });
    const not = { series: 'ROD1028', period: 12, from: '2027-10-01' };
    expect(await reader().read([wanted, not])).toEqual([{ series: 'ROD1028', period: 11, rate: 5.4 }]);
    expect(asked).toHaveLength(3);
  });

  it('follows no address out of the site, and leaves a wrong table alone', async () => {
    for (const file of ['https://example.com/a.pdf', '//example.com/a.pdf', '/api/public/../x.pdf', 7]) {
      const asked = site({
        [LIST]: list,
        '/api/modules/treasury-bond-table-search?table_id=7': { file_url: file },
      });
      expect(await reader().read([wanted])).toEqual([]);
      expect(asked).toHaveLength(2);
    }
  });

  it('asks for twenty at once at most, and opens no large file', async () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ id: i + 1, label: `${2000 + i}-01-01 -> x` }));
    const files: Record<string, unknown> = {
      [LIST]: [{ name: 'ROD1028', tables: many }],
      '/api/public/a.pdf': table('ROD1028', 11, '5,40'),
    };
    for (const t of many)
      files[`/api/modules/treasury-bond-table-search?table_id=${t.id}`] = { file_url: '/api/public/a.pdf' };
    const all = many.map((_, i) => ({ series: 'ROD1028', period: 11, from: `${2000 + i}-01-01` }));
    site(files);
    expect(await reader().read(all)).toHaveLength(20);
    files['/api/public/a.pdf'] = table('ROD1028', 11, '5,40') + ' '.repeat(3_000_000);
    expect(await reader().read(all.slice(0, 1))).toEqual([]);
  });

  it('gives up when the site refuses', async () => {
    site({});
    await expect(reader().read([wanted])).rejects.toThrow('HTTP 404');
  });
});

import { type PdfText, readPdf } from '../reading/pdf.js';

/** A table that is missing here: an interest period of a series, by the first day it starts on. */
export interface WantedRate {
  series: string;
  /** 1-based. */
  period: number;
  from: string;
}

/** Where newly published interest tables come from. */
export abstract class BondTables {
  /** Rates found among `wanted`, in percent a year; one not published yet is left out. */
  abstract read(wanted: WantedRate[]): Promise<{ series: string; period: number; rate: number }[]>;
}

const percent = (text: string | undefined) => {
  const rate = Number(text?.replace(',', '.'));
  return text && rate >= 0 && rate < 40 ? rate : null;
};

/** The rate an interest table is for, when the table really is of this series and period. */
export function rateOfTable(text: string, { series, period }: WantedRate): number | null {
  if (!new RegExp(`\\b${series}\\b`).test(text)) return null;
  if (Number(/Okres odsetkowy:\s*(\d+)/.exec(text)?.[1]) !== period) return null;
  return percent(/Oprocentowanie w bie\S+ okresie:\s*(\d{1,2},\d{1,2}) ?%/.exec(text)?.[1]);
}

/** The first rate from an issue letter: OTS have no table, only an empty page. The site has linked a wrong letter once. */
export function rateOfLetter(text: string, series: string): number | null {
  const flat = text.replace(/\s+/g, ' ');
  if (!new RegExp(`skr\\S+ ${series}\\b`).test(flat)) return null;
  return percent(
    /(?:stopa procentowa|jest sta\S+ i|Oprocentowanie obligacji) wynosi (\d{1,2},\d{1,2}) ?%/.exec(flat)?.[1],
  );
}

const SITE = 'https://www.obligacjeskarbowe.pl';
/** The site refuses quick readers, so a pause stands before each request, and one pass asks for a few tables only. */
const PAUSE_MS = 2_000;
const AT_ONCE = 20;
const MOST_BYTES = 3_000_000;

interface Listed {
  name: string;
  tables: { id: number; label: string }[];
}

/** The Ministry of Finance: official, free, without a key. It learns from which address which public tables are read. */
export class PublicBondTables extends BondTables {
  constructor(
    private readonly pause = PAUSE_MS,
    private readonly pdf: (data: Uint8Array) => Promise<PdfText> = (data) => readPdf(data, []),
  ) {
    super();
  }

  async read(wanted: WantedRate[]) {
    const all = await this.json<Listed[]>('/api/modules/treasury-bond-table-filter-options');
    const byName = new Map(all.map((s) => [s.name, s.tables]));
    const out: { series: string; period: number; rate: number }[] = [];
    let asked = 0;
    for (const w of wanted) {
      const letter = w.series.startsWith('OTS');
      const table = byName.get(w.series)?.find((t) => t.label.startsWith(w.from));
      if (!table && !letter) continue;
      if (++asked > AT_ONCE) break;
      const text = await this.document(
        letter
          ? `/api/modules/treasury-bond-issue-search?issue_id=${w.series.toLowerCase()}`
          : `/api/modules/treasury-bond-table-search?table_id=${Number(table!.id)}`,
      );
      const rate = text && (letter ? rateOfLetter(text, w.series) : rateOfTable(text, w));
      if (typeof rate === 'number') out.push({ series: w.series, period: w.period, rate });
    }
    return out;
  }

  private async document(address: string): Promise<string | null> {
    const { file_url: file } = await this.json<{ file_url?: unknown }>(address);
    // Only a file of the same site, whatever the answer says.
    if (typeof file !== 'string' || !/^\/api\/public\/[\w-]+\.pdf$/.test(file)) return null;
    const res = await this.get(file);
    const data = new Uint8Array(await res.arrayBuffer());
    if (data.length > MOST_BYTES) return null;
    const pdf = await this.pdf(data);
    return pdf.kind === 'text' ? pdf.text : null;
  }

  private async json<T>(address: string): Promise<T> {
    return (await (await this.get(address)).json()) as T;
  }

  private async get(address: string): Promise<Response> {
    await new Promise((done) => setTimeout(done, this.pause));
    const res = await fetch(SITE + address, {
      headers: { 'User-Agent': 'OpenFiorino/1.0' },
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`bond tables: HTTP ${res.status}`);
    return res;
  }
}

/** For tests: every table is out and says 3.5%. */
export class FakeBondTables extends BondTables {
  async read(wanted: WantedRate[]) {
    return wanted.map(({ series, period }) => ({ series, period, rate: 3.5 }));
  }
}

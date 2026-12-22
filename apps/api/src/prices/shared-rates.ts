import { today } from '../common/dates.js';

/** Where rates come from, each asked on its own, so one that fails does not take the others away. */
export const RATE_SOURCES = ['deposit', 'bond', 'homeLoan', 'nbp', 'wibor'] as const;
export type RateSource = (typeof RATE_SOURCES)[number];

export type RateKind =
  | 'deposit'
  | 'bond'
  | 'home_loan'
  | 'nbp_ref'
  | 'nbp_lom'
  | 'nbp_dep'
  | 'nbp_red'
  | 'nbp_dys'
  | 'wibor_1m'
  | 'wibor_3m'
  | 'wibor_6m';

export interface SharedRate {
  kind: RateKind;
  /** The first day it applies; for a monthly average the first of its month. */
  since: string;
  /** Percent a year. */
  rate: number;
}

/** WIBOR is off until the owner of the server switches it on: its rights of use for a paid service are not settled. */
export const wiborOn = () => process.env['WIBOR_RATES'] === 'on';

/** Public rates kept once for the whole server. */
export abstract class SharedRates {
  abstract read(source: RateSource): Promise<SharedRate[]>;
}

const ECB = 'https://data-api.ecb.europa.eu/service/data/MIR/';
/** New deposits of households up to a year, and all new home loans in zloty. */
const SERIES = { deposit: 'M.PL.B.L22.F.R.A.2250.PLN.N', home_loan: 'M.PL.B.A2C.A.R.A.2250.PLN.N' };
const BONDS = 'https://www.gov.pl/web/finanse/biezaca-oferta2';
const NBP = 'https://static.nbp.pl/dane/stopy/stopy_procentowe_archiwum.xml';
const WIBOR =
  'https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/irt_st_m?format=JSON&geo=PL&int_rt=IRT_M1&int_rt=IRT_M3&int_rt=IRT_M6&lastTimePeriod=3';

const possible = (rate: number) => rate >= 0 && rate < 50;

/** The last row of the ECB's table. */
export function ecbIn(kind: 'deposit' | 'home_loan', csv: string): SharedRate {
  const [head, ...rows] = csv.trim().split(/\r?\n/);
  const names = (head ?? '').split(',');
  // Texts with commas stand only after these two columns.
  const cells = (rows.at(-1) ?? '').split(',');
  const month = cells[names.indexOf('TIME_PERIOD')] ?? '';
  const rate = Number(cells[names.indexOf('OBS_VALUE')] ?? '');
  if (!/^\d{4}-\d{2}$/.test(month) || !rate || !possible(rate)) throw new Error('ECB: no rate');
  return { kind, since: `${month}-01`, rate };
}

/** The first-year rate of the ten-year bonds sold in the month of `day`: `EDO1236` is sold in December 2026. */
export function bondIn(page: string, day: string): SharedRate {
  const text = page
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;| /g, ' ')
    .replace(/\s+/g, ' ');
  const series = `EDO${day.slice(5, 7)}${String((Number(day.slice(0, 4)) + 10) % 100).padStart(2, '0')}`;
  for (let at = text.indexOf(series); at >= 0; at = text.indexOf(series, at + 1)) {
    const said = /w pierwszym[^%]{0,120}?(\d{1,2},\d{1,2}) ?%/i.exec(text.slice(at, at + 600));
    if (said) {
      return { kind: 'bond', rate: Number(said[1]!.replace(',', '.')), since: `${day.slice(0, 7)}-01` };
    }
  }
  throw new Error('bonds: no rate');
}

const NBP_IDS = { ref: 'nbp_ref', lom: 'nbp_lom', dep: 'nbp_dep', red: 'nbp_red', dys: 'nbp_dys' } as const;

/**
 * Every change of the NBP rates since 1998. The deposit and discount rates came later, so early entries lack them.
 * One wrong entry refuses the whole file: a hole in the history would show a rate that did not apply.
 */
export function nbpIn(xml: string): SharedRate[] {
  if (!/<\/stopy_procentowe_archiwum>\s*$/.test(xml)) throw new Error('NBP rates: not the whole file');
  const out: SharedRate[] = [];
  for (const [, since, body] of xml.matchAll(
    /<pozycje\s+obowiazuje_od="([^"]*)"\s*>([\s\S]*?)<\/pozycje>/g,
  )) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(since!)) throw new Error('NBP rates: wrong day');
    const own: SharedRate[] = [];
    for (const [, id, text] of body!.matchAll(/<pozycja\s+id="(\w+)"\s+oprocentowanie="([^"]*)"/g)) {
      const kind = NBP_IDS[id as keyof typeof NBP_IDS];
      if (!kind) continue;
      const rate = /^\d{1,2}(,\d{1,3})?$/.test(text!) ? Number(text!.replace(',', '.')) : NaN;
      if (!possible(rate)) throw new Error('NBP rates: wrong rate');
      own.push({ kind, since: since!, rate });
    }
    if (!own.some((r) => r.kind === 'nbp_ref')) throw new Error('NBP rates: no reference rate');
    out.push(...own);
  }
  if (!out.length) throw new Error('NBP rates: none');
  return out;
}

interface EurostatRates {
  id?: string[];
  size?: number[];
  value?: Record<string, number>;
  dimension?: Record<string, { category?: { index?: Record<string, number> } }>;
}
const TENORS = { IRT_M1: 'wibor_1m', IRT_M3: 'wibor_3m', IRT_M6: 'wibor_6m' } as const;

/** The newest monthly average of each length; a month without a value yet falls back to the one before. */
export function wiborIn(body: EurostatRates | null): SharedRate[] {
  const { id = [], size = [], value = {}, dimension = {} } = body ?? {};
  const place = (name: string) => id.indexOf(name);
  const months = dimension['time']?.category?.index ?? {};
  const kinds = dimension['int_rt']?.category?.index ?? {};
  /** How far apart neighbours of a dimension are in the flat list of values. */
  const step = (name: string) => size.slice(place(name) + 1).reduce((a, b) => a * b, 1);
  const out = Object.entries(TENORS).flatMap(([code, kind]) => {
    if (!(code in kinds)) return [];
    const newest = Object.keys(months)
      .filter((m) => /^\d{4}-\d{2}$/.test(m))
      .toSorted((a, b) => b.localeCompare(a))
      .map((m) => ({ m, rate: value[String(kinds[code]! * step('int_rt') + months[m]! * step('time'))] }))
      .find((x) => typeof x.rate === 'number');
    return newest && possible(newest.rate!) ? [{ kind, since: `${newest.m}-01`, rate: newest.rate! }] : [];
  });
  if (place('time') < 0 || place('int_rt') < 0 || !out.length) throw new Error('Eurostat: no WIBOR');
  return out;
}

/** The European Central Bank, the Ministry of Finance, the National Bank of Poland and Eurostat: public, without a key. */
export class PublicSharedRates extends SharedRates {
  private async text(url: string, headers: Record<string, string> = {}): Promise<string> {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'OpenFiorino/1.0', ...headers },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }

  private async ecb(kind: 'deposit' | 'home_loan') {
    const url = `${ECB}${SERIES[kind]}?lastNObservations=1`;
    return [ecbIn(kind, await this.text(url, { Accept: 'text/csv' }))];
  }

  async read(source: RateSource): Promise<SharedRate[]> {
    if (source === 'deposit') return this.ecb('deposit');
    if (source === 'homeLoan') return this.ecb('home_loan');
    if (source === 'bond') return [bondIn(await this.text(BONDS), today())];
    if (source === 'nbp') return nbpIn(await this.text(NBP));
    return wiborIn(JSON.parse(await this.text(WIBOR)) as EurostatRates);
  }
}

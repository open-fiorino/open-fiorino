import { today } from '../common/dates.js';

export interface SavingRate {
  kind: 'deposit' | 'bond';
  /** Percent a year, before tax. */
  rate: number;
  /** `YYYY-MM` the rate is for. */
  month: string;
}

/** What saving pays: each rate on its own, so one source that fails does not take the other away. */
export abstract class SavingRates {
  abstract read(kind: SavingRate['kind']): Promise<SavingRate>;
}

const DEPOSITS =
  'https://data-api.ecb.europa.eu/service/data/MIR/M.PL.B.L22.F.R.A.2250.PLN.N?lastNObservations=1';
const BONDS = 'https://www.gov.pl/web/finanse/biezaca-oferta2';

/** The last row of the ECB's table: the average rate of new deposits of households, up to a year. */
export function depositIn(csv: string): SavingRate {
  const [head, ...rows] = csv.trim().split(/\r?\n/);
  const names = (head ?? '').split(',');
  // Texts with commas stand only after these two columns.
  const cells = (rows.at(-1) ?? '').split(',');
  const month = cells[names.indexOf('TIME_PERIOD')] ?? '';
  const rate = Number(cells[names.indexOf('OBS_VALUE')] ?? '');
  if (!/^\d{4}-\d{2}$/.test(month) || !(rate > 0 && rate < 50)) throw new Error('ECB: no rate');
  return { kind: 'deposit', rate, month };
}

/** The first-year rate of the ten-year bonds sold in the month of `day`: `EDO1236` is sold in December 2026. */
export function bondIn(page: string, day: string): SavingRate {
  const text = page
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;| /g, ' ')
    .replace(/\s+/g, ' ');
  const series = `EDO${day.slice(5, 7)}${String((Number(day.slice(0, 4)) + 10) % 100).padStart(2, '0')}`;
  for (let at = text.indexOf(series); at >= 0; at = text.indexOf(series, at + 1)) {
    const said = /w pierwszym[^%]{0,120}?(\d{1,2},\d{1,2}) ?%/i.exec(text.slice(at, at + 600));
    if (said) return { kind: 'bond', rate: Number(said[1]!.replace(',', '.')), month: day.slice(0, 7) };
  }
  throw new Error('bonds: no rate');
}

/** The European Central Bank for deposits, the Ministry of Finance for bonds: official, free, without a key. */
export class PublicSavingRates extends SavingRates {
  private async text(url: string, headers: Record<string, string>): Promise<string> {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Bilans/1.0', ...headers },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.text();
  }

  async read(kind: SavingRate['kind']) {
    return kind === 'deposit'
      ? depositIn(await this.text(DEPOSITS, { Accept: 'text/csv' }))
      : bondIn(await this.text(BONDS, {}), today());
  }
}

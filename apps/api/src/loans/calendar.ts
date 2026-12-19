import { addDays, daysBetween } from '../common/dates.js';

/** How a bank counts days of interest. `months`: a twelfth of the yearly rate for every installment. */
export const DAY_COUNTS = ['months', '30/360', 'act/365', 'act/360'] as const;
export type DayCount = (typeof DAY_COUNTS)[number];

/** Easter Sunday of the Gregorian calendar (Meeus). */
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const e = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - d - (c % 4)) % 7;
  const m = Math.floor((a + 11 * d + 22 * e) / 451);
  const n = d + e - 7 * m + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

/** Days off work by the act of 18 January 1951; 24 December since 2025. */
const FIXED = ['01-01', '01-06', '05-01', '05-03', '08-15', '11-01', '11-11', '12-25', '12-26'];
const cache = new Map<number, Set<string>>();
function holidays(year: number): Set<string> {
  let days = cache.get(year);
  if (!days) {
    const sunday = easter(year);
    days = new Set([
      ...FIXED.map((d) => `${year}-${d}`),
      ...(year >= 2025 ? [`${year}-12-24`] : []),
      addDays(sunday, 1),
      addDays(sunday, 60),
    ]);
    cache.set(year, days);
  }
  return days;
}

/** `iso`, or the first working day after it: not a weekend and not a Polish public holiday. */
export function workingDay(iso: string): string {
  let day = iso;
  while (
    [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay()) ||
    holidays(Number(day.slice(0, 4))).has(day)
  ) {
    day = addDays(day, 1);
  }
  return day;
}

/** Part of a year between two days, the way the contract counts it. */
export function yearPart(from: string, to: string, count: DayCount): number {
  if (count === 'act/365') return daysBetween(from, to) / 365;
  if (count === 'act/360') return daysBetween(from, to) / 360;
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return ((y2 - y1) * 360 + (m2 - m1) * 30 + (Math.min(d2, 30) - Math.min(d1, 30))) / 360;
}

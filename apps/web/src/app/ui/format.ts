import { Pipe, type PipeTransform } from '@angular/core';

const NBSP = ' ';
const formats = new Map<string, Intl.NumberFormat>();
const number = (min: number, max: number) => {
  const key = `${min}-${max}`;
  let f = formats.get(key);
  if (!f) {
    f = new Intl.NumberFormat('pl-PL', {
      minimumFractionDigits: min,
      maximumFractionDigits: max,
      useGrouping: 'always',
    });
    formats.set(key, f);
  }
  return f;
};
const signed = (x: number, text: string, sign: boolean) => `${x < 0 ? '−' : sign && x > 0 ? '+' : ''}${text}`;
const unit = (currency: string) => (currency === 'PLN' ? 'zł' : currency);

/** `1 234,50 zł`; whole zloty when `digits` is 0. */
export function money(x: number, { sign = false, digits = 2, currency = 'PLN' } = {}): string {
  const r = Number(x.toFixed(digits));
  return signed(r, number(digits, digits).format(Math.abs(r)), sign) + NBSP + unit(currency);
}
/** Short form for axes: `120 tys.` */
export function short(x: number): string {
  const a = Math.abs(x);
  if (a >= 1e6) return signed(x, `${number(0, 2).format(a / 1e6)}${NBSP}mln`, false);
  if (a >= 1e4) return signed(x, `${number(0, 1).format(a / 1e3)}${NBSP}tys.`, false);
  return signed(x, number(0, 0).format(a), false);
}
export function percent(x: number, { sign = false, digits = 1 } = {}): string {
  const r = Number((x * 100).toFixed(digits));
  return signed(r, number(digits, digits).format(Math.abs(r)), sign) + '%';
}
export const quantity = (x: number) => number(0, 6).format(x);

const date = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pl-PL', { ...o, timeZone: 'UTC' });
const DAY = date({ day: 'numeric', month: 'long', year: 'numeric' });
const SHORT_DAY = date({ day: 'numeric', month: 'short', year: 'numeric' });
const MONTH = date({ month: 'short', year: 'numeric' });
const LONG_MONTH = date({ month: 'long', year: 'numeric' });
const utc = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso.endsWith('Z') ? iso : `${iso}Z`);
export const day = (iso: string) => DAY.format(utc(iso));
export const shortDay = (iso: string) => SHORT_DAY.format(utc(iso));
export const month = (iso: string) => MONTH.format(utc(iso));
const MOMENT = new Intl.DateTimeFormat('pl-PL', { dateStyle: 'medium', timeStyle: 'short' });
/** A moment in the reader's own time zone, like `22 gru 2026, 14:05`, e.g. when someone signed in. */
export const moment = (iso: string) => MOMENT.format(new Date(iso));
/** `listopad 2026` from `2026-11` or a full date. */
export const longMonth = (iso: string) => LONG_MONTH.format(utc(iso.length === 7 ? `${iso}-01` : iso));
const DAY_OF_MONTH = date({ day: 'numeric', month: 'long' });
const WEEKDAY = date({ weekday: 'long', day: 'numeric', month: 'long' });
/** `27 grudnia` */
export const dayOfMonth = (iso: string) => DAY_OF_MONTH.format(utc(iso));
/** `wtorek, 27 grudnia` */
export const weekday = (iso: string) => WEEKDAY.format(utc(iso));
/** `2026-12-22` in the reader's own time zone, `offset` days later. */
export const today = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toLocaleDateString('sv-SE');

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Lower case without Polish marks, so "kredyty" finds "Kredyty" and "oszczedzanie" finds "Oszczędzanie". */
export const plain = (text: string) =>
  text
    .toLocaleLowerCase('pl')
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export const SHORT_MONTHS = [
  'sty',
  'lut',
  'mar',
  'kwi',
  'maj',
  'cze',
  'lip',
  'sie',
  'wrz',
  'paź',
  'lis',
  'gru',
];
const MONTH_NAMES = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
];
/** `sty` from `2026-01` or a full date, for axes. */
export const shortMonth = (iso: string) => SHORT_MONTHS[Number(iso.slice(5, 7)) - 1];
/** `styczeń` from `2026-01` or a full date, without the year. */
export const monthName = (iso: string) => MONTH_NAMES[Number(iso.slice(5, 7)) - 1];

/** Polish plural: plural(5, 'zakup', 'zakupy', 'zakupów') -> `5 zakupów`. */
export function plural(n: number, one: string, few: string, many: string): string {
  const t = n % 10;
  const h = n % 100;
  const word = n === 1 ? one : t >= 2 && t <= 4 && (h < 12 || h > 14) ? few : many;
  return `${number(0, 0).format(n)}${NBSP}${word}`;
}

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(x: number | null | undefined, sign?: 'sign' | '', currency = 'PLN', digits = 2): string {
    return x === null || x === undefined ? '–' : money(x, { sign: sign === 'sign', currency, digits });
  }
}
@Pipe({ name: 'pct' })
export class PercentPipe implements PipeTransform {
  transform(x: number | null | undefined, sign?: 'sign' | '', digits = 1): string {
    return x === null || x === undefined ? '–' : percent(x, { sign: sign === 'sign', digits });
  }
}
@Pipe({ name: 'qty' })
export class QuantityPipe implements PipeTransform {
  transform = (x: number | null | undefined) => (x === null || x === undefined ? '–' : quantity(x));
}
@Pipe({ name: 'day' })
export class DayPipe implements PipeTransform {
  transform = (iso: string | null | undefined) => (iso ? shortDay(iso) : '–');
}

import { afterAll, describe, expect, it } from 'vitest';
import { Sort } from '../ui/sort';
import { day, money, moment, month, percent, short, weekdays } from '../ui/format';
import { numberProblem, readNumber, typed } from '../ui/number-input';
import { type Language, localeOf, pickLanguage, useLanguage } from './i18n';

const nb = (s: string) => s.replace(/[\u00a0\u202f]/g, ' ');

async function speak(lang: Language, at: string) {
  await useLanguage(lang, undefined, at);
}

afterAll(() => useLanguage('pl'));

describe('the language', () => {
  it('is the first one of the browser the app knows, else English', () => {
    expect(pickLanguage(['pl-PL'])).toBe('pl');
    expect(pickLanguage(['en-US'])).toBe('en');
    expect(pickLanguage(['de-DE'])).toBe('en');
    expect(pickLanguage(['de-DE', 'pl'])).toBe('pl');
    expect(pickLanguage(['de-DE', 'en-GB', 'pl'])).toBe('en');
    expect(pickLanguage([])).toBe('en');
  });

  it('is the saved choice whatever the browser says', () => {
    expect(pickLanguage(['pl-PL'], 'en')).toBe('en');
    expect(pickLanguage(['en-US'], 'pl')).toBe('pl');
    expect(pickLanguage(['pl-PL'], 'auto')).toBe('pl');
    expect(pickLanguage(['de-DE'], null)).toBe('en');
  });

  it('writes English as the English region of the browser does, else as in Great Britain', () => {
    expect(localeOf('en', ['en-US'])).toBe('en-US');
    expect(localeOf('en', ['de-DE', 'en-AU'])).toBe('en-AU');
    expect(localeOf('en', ['pl-PL'])).toBe('en-GB');
    expect(localeOf('en', ['en'])).toBe('en-GB');
    expect(localeOf('en', ['en-not a tag'])).toBe('en-GB');
    expect(localeOf('pl', ['en-US'])).toBe('pl-PL');
  });
});

const rows = [{ name: 'Żaba' }, { name: 'apple' }, { name: 'Ćma' }, { name: 'zebra' }, { name: 'cat' }];
const sorted = () => {
  const s = new Sort();
  s.pick('name', false);
  return s.rows(rows).map((r) => r.name);
};

describe.each([
  {
    at: 'pl-PL',
    lang: 'pl' as const,
    money: '−1 234,50 zł',
    pct: '+12,5%',
    axis: ['120 tys.', '1,5 mln', '950'],
    day: '24 gru 2026',
    moment: /^24 gru 2026, \d\d:\d\d$/,
    month: 'gru 2026',
    week: 'pon.',
    order: ['apple', 'cat', 'Ćma', 'zebra', 'Żaba'],
  },
  {
    at: 'en-GB',
    lang: 'en' as const,
    money: '−1,234.50 zł',
    pct: '+12.5%',
    axis: ['120k', '1.5m', '950'],
    day: '24 Dec 2026',
    moment: /^24 Dec 2026, \d\d:\d\d$/,
    month: 'Dec 2026',
    week: 'Mon',
    order: ['apple', 'cat', 'Ćma', 'Żaba', 'zebra'],
  },
  {
    at: 'en-US',
    lang: 'en' as const,
    money: '−1,234.50 zł',
    pct: '+12.5%',
    axis: ['120k', '1.5m', '950'],
    day: 'Dec 24, 2026',
    moment: /^Dec 24, 2026, \d\d:\d\d (AM|PM)$/,
    month: 'Dec 2026',
    week: 'Mon',
    order: ['apple', 'cat', 'Ćma', 'Żaba', 'zebra'],
  },
])('formats in $at', (f) => {
  it('amounts with zł after them, percentages and axes', async () => {
    await speak(f.lang, f.at);
    expect(nb(money(-1234.5))).toBe(f.money);
    expect(nb(percent(0.125, { sign: true }))).toBe(f.pct);
    expect([120_000, 1_500_000, 950].map((x) => nb(short(x)))).toEqual(f.axis);
  });

  it('dates in words', async () => {
    await speak(f.lang, f.at);
    expect(nb(day('2026-12-24'))).toBe(f.day);
    expect(nb(moment('2026-12-24T12:00:00'))).toMatch(f.moment);
    expect(nb(month('2026-12-24'))).toBe(f.month);
    expect(weekdays(1)[0]).toBe(f.week);
  });

  it('sorts names with Polish letters among the rest', async () => {
    await speak(f.lang, f.at);
    expect(sorted()).toEqual(f.order);
  });
});

/** What a person types, and what Polish and English make of it. */
const TYPED: [string, number | 'unclear' | null, number | 'unclear' | null][] = [
  ['1234.50', 1234.5, 1234.5],
  ['1234,50', 1234.5, 1234.5],
  ['1,234.50', 1234.5, 1234.5],
  ['1 234,50', 1234.5, 1234.5],
  ['1,234', 1.234, 'unclear'],
  ['1.234', 'unclear', 1.234],
  ['1 234', 1234, 1234],
  ['1.234.567,89', 1234567.89, 1234567.89],
  ['1,234,567', 1234567, 1234567],
  ['0,125', 0.125, 0.125],
  ['12345,678', 12345.678, 12345.678],
  ['−1 234,50 zł', -1234.5, -1234.5],
  ['-1,234.50 zł', -1234.5, -1234.5],
  ['12,5%', 12.5, 12.5],
  [',5', 0.5, 0.5],
  ['1 2', null, null],
  ['1,23,4', null, null],
  ['1.234,567.8', null, null],
  ['abc', null, null],
  ['1e5', null, null],
  ['', null, null],
];

describe('typing a number', () => {
  it.each(TYPED)('reads %s as %s in Polish and %s in English', (text, pl, en) => {
    expect(readNumber(text, ',')).toBe(pl);
    expect(readNumber(text, '.')).toBe(en);
  });

  const field = (value: string, attrs: Record<string, string> = {}) => {
    const el = document.createElement('input');
    el.value = value;
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };

  it('asks which number was meant when it reads two ways', async () => {
    await speak('en', 'en-GB');
    expect(numberProblem(field('1,234', { step: '0.01' }))).toBe(
      'Is it 1234 or 1.234? Type the number without a thousands separator.',
    );
    await speak('pl', 'pl-PL');
    expect(numberProblem(field('1.234', { step: '0.01' }))).toBe(
      'Czy chodzi o 1234, czy o 1,234? Wpisz liczbę bez separatora tysięcy.',
    );
    expect(numberProblem(field('1,234', { step: '0.01' }))).toBe('Najwyżej dwa miejsca po przecinku');
  });

  it('checks the limits and the step of the field', async () => {
    await speak('pl', 'pl-PL');
    expect(numberProblem(field('1 234,50', { step: '0.01', min: '0.01' }))).toBe('');
    expect(numberProblem(field('', { required: '' }))).toBe('Uzupełnij to pole');
    expect(numberProblem(field(''))).toBe('');
    expect(numberProblem(field('x'))).toBe('Wpisz liczbę');
    expect(numberProblem(field('0', { min: '0.01', step: '0.01' }))).toBe('Wpisz więcej niż zero');
    expect(numberProblem(field('1', { min: '2' }))).toBe('Najmniej 2');
    expect(numberProblem(field('5', { max: '2.5', step: 'any' }))).toBe('Najwięcej 2,5');
    expect(numberProblem(field('1,5'))).toBe('Wpisz liczbę całkowitą');
    expect(numberProblem(field('1,5', { step: 'any' }))).toBe('');
  });

  it('shows a number with the decimal sign of the language', async () => {
    await speak('pl', 'pl-PL');
    expect(typed(1234.5)).toBe('1234,5');
    await speak('en', 'en-US');
    expect(typed(1234.5)).toBe('1234.5');
  });
});

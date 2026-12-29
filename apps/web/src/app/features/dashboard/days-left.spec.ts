import { afterAll, describe, expect, it } from 'vitest';
import { useLanguage } from '../../core/i18n';
import type { DueReminder } from '../../core/reminders';
import { daysLeft, goodThings, reminderRow } from './model';

const words = () =>
  ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-31', '2027-01-01', '2027-01-26', '2026-12-26'].map(
    (d) => daysLeft(d, '2026-12-27')?.replace(/\s/g, ' ') ?? null,
  );

afterAll(() => useLanguage('pl'));

describe('days left', () => {
  it('says today, tomorrow, 2 to 4 and 5 and more in Polish, nothing once past', async () => {
    await useLanguage('pl');
    expect(words()).toEqual(['dziś', 'jutro', 'za 2 dni', 'za 4 dni', 'za 5 dni', 'za 30 dni', null]);
  });

  it('says the same in English', async () => {
    await useLanguage('en');
    expect(words()).toEqual(['today', 'tomorrow', 'in 2 days', 'in 4 days', 'in 5 days', 'in 30 days', null]);
  });
});

const KINDS: [DueReminder['kind'], string][] = [
  ['own', 'bell'],
  ['ike', 'limits'],
  ['pit', 'taxes'],
  ['price', 'shares'],
  ['payment', 'payments'],
  ['statement', 'file'],
  ['bank', 'bank'],
  ['envelope', 'envelope'],
  ['deposit', 'deposit'],
  ['loan', 'loans'],
  ['rate', 'loans'],
];
const reminder = (kind: DueReminder['kind'], amount: number | null): DueReminder => ({
  key: `${kind}:1`,
  kind,
  text: 'Ola',
  day: '2026-12-27',
  date: '2026-12-31',
  title: 'Ola',
  note: null,
  amount,
  link: null,
  action: null,
});
const line = (kind: DueReminder['kind'], amount: number | null = null) =>
  reminderRow(reminder(kind, amount), '2026-12-29').note?.replace(/\s/g, ' ');

describe('icons and days of things to do', () => {
  it('gives each kind of thing the icon of its screen', () => {
    expect(KINDS.map(([k]) => [k, reminderRow(reminder(k, null), '2026-12-29').icon])).toEqual(KINDS);
  });

  it('gives each kind of good news its icon', () => {
    const lower = { month: '2026-11', before: '2026-10', spent: 1, previous: 2, less: 1, key: 's' };
    const rule = { id: 'spreadRisk', met: null, now: { known: false }, hidden: false } as const;
    const news = { title: 'Ola', line: '', pillar: null, open: null };
    expect(goodThings(news, lower, { rule, key: 'r' }).map((g) => [g.kind, g.icon])).toEqual([
      ['news', 'badge'],
      ['spending', 'chart'],
      ['rule', 'target'],
    ]);
  });

  it('says the amount or the day, and the days left, in Polish', async () => {
    await useLanguage('pl');
    expect(line('payment', 1234.5)).toBe('1 234,50 zł, za 2 dni');
    expect(line('ike')).toBe('31 gru, za 2 dni');
  });

  it('says the same in English', async () => {
    await useLanguage('en');
    expect(line('loan', 1234.5)).toBe('1,234.50 zł, in 2 days');
    expect(line('ike')).toBe('31 Dec, in 2 days');
  });
});

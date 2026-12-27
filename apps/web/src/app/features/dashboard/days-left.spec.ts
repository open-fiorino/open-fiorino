import { afterAll, describe, expect, it } from 'vitest';
import { useLanguage } from '../../core/i18n';
import { daysLeft } from './model';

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

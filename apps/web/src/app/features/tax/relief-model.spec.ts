import { describe, expect, it } from 'vitest';
import { bar, inDays, planChoices, remindDay, status } from './relief-model';

const plain = (s: string) => s.replace(/\s/g, ' ');

describe('relief limit', () => {
  const l = { limit: 28_260, paid: 24_000 };

  it('says what is left, used up or over in words', () => {
    expect(plain(status(l).text)).toBe('Zostało 4 260 zł limitu');
    expect(status({ limit: 100, paid: 100 })).toEqual({ text: 'Limit wykorzystany', over: false });
    expect(plain(status({ limit: 100, paid: 150 }).text)).toBe('Uwaga: limit przekroczony o 50 zł');
  });

  it('previews a planned deposit', () => {
    expect(status(l, 4_260).text).toBe('Po wpłacie: limit wykorzystany');
    expect(status(l, 5_000)).toMatchObject({ over: true });
    expect(plain(status(l, 5_000).text)).toContain('przekroczony o 740 zł');
  });

  it('draws the plan after the deposits and turns red over the limit', () => {
    expect(bar({ limit: 100, paid: 50 }, 25)).toEqual([
      { share: 0.5, tone: 'dark' },
      { share: 0.25, tone: 'light' },
    ]);
    expect(bar({ limit: 100, paid: 90 }, 25)).toEqual([{ share: 1, tone: 'err' }]);
  });

  it('offers round amounts below what is left and the rest', () => {
    expect(planChoices(4_260)).toEqual([1_000, 2_000, 4_260]);
    expect(planChoices(1_500)).toEqual([1_000, 1_500]);
    expect(planChoices(0)).toEqual([]);
  });

  it('counts days to a date', () => {
    expect(inDays(9)).toBe('za 9 dni');
    expect(inDays(0)).toBe('dziś');
    expect(inDays(-3)).toBe('minął 3 dni temu');
  });
});

describe('remindDay', () => {
  it('reminds three days before a tax date, but not before today', () => {
    expect(remindDay('2026-12-31', '2026-12-22')).toBe('2026-12-28');
    expect(remindDay('2026-12-31', '2026-12-30')).toBe('2026-12-30');
  });
});

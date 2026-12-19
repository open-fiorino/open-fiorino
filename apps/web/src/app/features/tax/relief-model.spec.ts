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
    expect(plain(status(l, 1_000).text)).toBe('Po wpłacie: zostanie 3 260 zł limitu');
    expect(plain(status({ limit: 100, paid: 0.5 }).text)).toBe('Zostało 99,50 zł limitu');
  });

  it('rounds sums to grosze before comparing them with the limit', () => {
    expect(status({ limit: 0.3, paid: 0.1 }, 0.2)).toEqual({
      text: 'Po wpłacie: limit wykorzystany',
      over: false,
    });
    expect(plain(status({ limit: 100, paid: 100.01 }).text)).toBe('Uwaga: limit przekroczony o 0,01 zł');
  });

  it('draws the plan after the deposits and turns red over the limit', () => {
    expect(bar({ limit: 100, paid: 50 }, 25)).toEqual([
      { share: 0.5, tone: 'dark' },
      { share: 0.25, tone: 'light' },
    ]);
    expect(bar({ limit: 100, paid: 90 }, 25)).toEqual([{ share: 1, tone: 'err' }]);
    expect(bar({ limit: 100, paid: 40 })).toEqual([{ share: 0.4, tone: 'dark' }]);
    expect(bar({ limit: 0, paid: 0 }, 10)).toEqual([]);
  });

  it('offers round amounts below what is left and the rest', () => {
    expect(planChoices(4_260)).toEqual([1_000, 2_000, 4_260]);
    expect(planChoices(1_500)).toEqual([1_000, 1_500]);
    expect(planChoices(0)).toEqual([]);
    expect(planChoices(-5)).toEqual([]);
    expect(planChoices(0.1 + 0.2)).toEqual([0.3]);
  });

  it('counts days to a date', () => {
    expect(inDays(9)).toBe('za 9 dni');
    expect(inDays(0)).toBe('dziś');
    expect(inDays(-3)).toBe('minął 3 dni temu');
    expect(inDays(1)).toBe('jutro');
    expect(inDays(-1)).toBe('minął wczoraj');
  });
});

describe('remindDay', () => {
  it('reminds three days before a tax date, but not before today', () => {
    expect(remindDay('2026-12-31', '2026-12-22')).toBe('2026-12-28');
    expect(remindDay('2026-12-31', '2026-12-30')).toBe('2026-12-30');
    expect(remindDay('2027-01-02', '2026-12-22')).toBe('2026-12-30');
    expect(remindDay('2028-03-02', '2028-01-01')).toBe('2028-02-28');
    expect(remindDay('2026-03-30', '2026-03-01')).toBe('2026-03-27');
  });
});

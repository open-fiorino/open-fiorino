import { describe, expect, it } from 'vitest';
import { bar, inDays, status } from './relief-model';

const plain = (s: string) => s.replace(/\s/g, ' ');

describe('relief limit', () => {
  const l = { limit: 28_260, paid: 24_000 };

  it('says what is left, used up or over in words', () => {
    expect(plain(status(l).text)).toBe('Zostało 4 260 zł limitu');
    expect(status({ limit: 100, paid: 100 })).toEqual({ text: 'Limit wykorzystany', over: false });
    expect(plain(status({ limit: 100, paid: 150 }).text)).toBe('Uwaga: limit przekroczony o 50 zł');
  });

  it('tells grosze apart', () => {
    expect(plain(status({ limit: 100, paid: 0.5 }).text)).toBe('Zostało 99,50 zł limitu');
    expect(status({ limit: 0.3, paid: 0.1 + 0.2 })).toEqual({ text: 'Limit wykorzystany', over: false });
    expect(plain(status({ limit: 100, paid: 100.01 }).text)).toBe('Uwaga: limit przekroczony o 0,01 zł');
    expect(status({ limit: 100, paid: 100.01 }).over).toBe(true);
  });

  it('draws the deposits and turns red over the limit', () => {
    expect(bar({ limit: 100, paid: 40 })).toEqual([{ share: 0.4, tone: 'dark' }]);
    expect(bar({ limit: 100, paid: 115 })).toEqual([{ share: 1, tone: 'err' }]);
    expect(bar({ limit: 0, paid: 0 })).toEqual([]);
  });

  it('counts days to a date', () => {
    expect(inDays(9)).toBe('za 9 dni');
    expect(inDays(0)).toBe('dziś');
    expect(inDays(-3)).toBe('minął 3 dni temu');
    expect(inDays(1)).toBe('jutro');
    expect(inDays(-1)).toBe('minął wczoraj');
  });
});

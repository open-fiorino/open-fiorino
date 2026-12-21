import { describe, expect, it } from 'vitest';
import { habits, shopKey } from './habits.js';

const key = (description: string, counterparty = '', counterAccount = '') =>
  shopKey({ description, counterparty, counterAccount });

describe('shopKey', () => {
  it('is the same for one shop whatever number, town or bill follows', () => {
    expect(key('PRACOWNIA ROZA 12 KRAKOW')).toBe(key('Pracownia Róża 77 WARSZAWA'));
    expect(key('Zakup kartą', 'PRACOWNIA ROZA 1')).toBe('pracownia roza');
    expect(key('PRACOWNIA ROZA')).not.toBe(key('PRACOWNIA LALEK'));
  });
  it('keeps people apart: the same account, or the very same name', () => {
    expect(key('Przelew', 'Anna Maria Przykład')).toBe('anna maria przyklad');
    expect(key('Przelew', 'Anna Maria Przykład')).not.toBe(key('Przelew', 'Anna Maria Inna'));
    expect(key('Za obiad', 'Jan', '111')).toBe(key('Za kino', 'Jan P.', '111'));
    expect(key('Przelew na telefon Jan A')).not.toBe(key('Przelew na telefon Jan B'));
  });
  it('is nothing where no word tells who it was', () => {
    for (const text of [
      'Przelew BLIK na telefon',
      'PRZELEW ŚRODKÓW',
      '*****1234',
      '',
      'BLIK REF 123',
      'Przelew własny',
    ])
      expect(key(text), text).toBeNull();
  });
});

describe('habits', () => {
  const of = (...categories: number[]) =>
    habits(categories.map((categoryId) => ({ key: 'sklep', categoryId }))).get('sklep');
  it('needs one choice, or two last ones that agree', () => {
    expect(of(1)).toBe(1);
    expect(of(1, 1, 2)).toBe(1);
    expect(of(2, 1, 1)).toBeUndefined();
    expect(habits([]).size).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import { ago, type Item, voteLabel } from './model';

const NOW = new Date('2026-12-22T12:00:00Z');
const plain = (s: string) => s.replace(/\u00a0/g, ' ');
const at = (minutesBack: number) => new Date(NOW.getTime() - minutesBack * 60_000).toISOString();

describe('feedback model', () => {
  it('says how long ago, the Polish way', () => {
    expect(plain(ago(at(0), NOW))).toBe('przed chwilą');
    expect(plain(ago(at(1), NOW))).toBe('1 minutę temu');
    expect(plain(ago(at(3), NOW))).toBe('3 minuty temu');
    expect(plain(ago(at(59), NOW))).toBe('59 minut temu');
    expect(plain(ago(at(60), NOW))).toBe('1 godzinę temu');
    expect(plain(ago(at(22 * 60), NOW))).toBe('22 godziny temu');
    expect(plain(ago(at(24 * 60), NOW))).toBe('wczoraj');
    expect(plain(ago(at(5 * 24 * 60), NOW))).toBe('5 dni temu');
  });

  it('shows the date after a month', () => {
    expect(plain(ago('2026-10-01T10:00:00Z', NOW))).toBe('1 października 2026');
  });

  it('names the vote action and the count', () => {
    const item = { title: 'Ciemny motyw', votes: 2, voted: false } as Item;
    expect(plain(voteLabel(item))).toBe('Zagłosuj: Ciemny motyw, 2 głosy');
    expect(plain(voteLabel({ ...item, voted: true, votes: 5 }))).toBe('Cofnij głos: Ciemny motyw, 5 głosów');
  });
});

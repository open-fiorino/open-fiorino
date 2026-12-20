import { describe, expect, it } from 'vitest';
import { type Choice, firstTop, publicProfile, type Shareable } from './public.js';

const all: Shareable = {
  level: 4,
  badges: [
    { id: 'firstStep', level: 1, home: false },
    { id: 'investingYears', level: 2, home: false },
    { id: 'yearWithoutSale', level: 1, home: false },
    { id: 'goalWithDate', level: 1, home: false },
    { id: 'team', level: 1, home: true },
  ],
  streaks: [
    { id: 'city', months: 31, home: false },
    { id: 'lights', months: 8, home: true },
    { id: 'orchard', months: 0, home: false },
  ],
};
const nothing: Choice = { crest: false, badges: false, homeBadges: false, streaks: false, top: [] };

describe('publicProfile', () => {
  it('shows only the name until something is switched on, or with badges off', () => {
    expect(publicProfile('Ola', nothing, all)).toEqual({ name: 'Ola' });
    const on = { crest: true, badges: true, homeBadges: true, streaks: true, top: ['team'] };
    expect(publicProfile('Ola', on, null)).toEqual({ name: 'Ola' });
  });

  it('shows each group by its own switch', () => {
    expect(publicProfile('Ola', { ...nothing, crest: true }, all)).toEqual({
      name: 'Ola',
      crest: { level: 4 },
    });
    expect(publicProfile('Ola', { ...nothing, badges: true, top: ['team', 'firstStep'] }, all)).toEqual({
      name: 'Ola',
      badges: { count: 4, top: [{ id: 'firstStep', level: 1, home: false }] },
    });
    expect(publicProfile('Ola', { ...nothing, homeBadges: true }, all)).toEqual({
      name: 'Ola',
      badges: { count: 1, top: [] },
    });
    expect(publicProfile('Ola', { ...nothing, streaks: true }, all).streaks).toEqual([
      { id: 'city', months: 31, home: false },
    ]);
    expect(
      publicProfile('Ola', { ...nothing, streaks: true, homeBadges: true }, all).streaks?.map((s) => s.id),
    ).toEqual(['city', 'lights']);
  });

  it('leaves out what is not there: no zero that says something is hidden', () => {
    const empty = { level: 1, badges: [], streaks: [] };
    const on = { crest: false, badges: true, homeBadges: true, streaks: true, top: ['million'] };
    expect(publicProfile('Ola', on, empty)).toEqual({ name: 'Ola' });
    // A private badge picked by hand is not among what can be shown, so it stays out.
    expect(publicProfile('Ola', on, all).badges).toEqual({ count: 5, top: [] });
  });

  it('copies nothing but the named fields', () => {
    const more = {
      ...all,
      points: 1312,
      badges: all.badges.map((b) => ({ ...b, on: '2026-01-01' })),
      streaks: all.streaks.map((s) => ({ ...s, missed: [3] })),
    };
    const on = { crest: true, badges: true, homeBadges: true, streaks: true, top: ['firstStep'] };
    expect(JSON.stringify(publicProfile('Ola', on, more))).not.toMatch(/1312|2026|missed/);
  });

  it('picks the three hardest for whoever has not picked', () => {
    expect(firstTop(all.badges, { badges: true, homeBadges: false })).toEqual([
      'yearWithoutSale',
      'investingYears',
      'firstStep',
    ]);
    expect(firstTop(all.badges, { badges: false, homeBadges: true })).toEqual(['team']);
    expect(firstTop([], { badges: true, homeBadges: true })).toEqual([]);
  });
});

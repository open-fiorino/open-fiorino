import { describe, expect, it } from 'vitest';
import { type Choice, firstTop, publicProfile, type Shareable } from './public.js';

const all: Shareable = {
  level: 4,
  badges: [
    { id: 'firstPurchase', level: 1, home: false },
    { id: 'investingYears', level: 2, home: false },
    { id: 'steelNerves', level: 1, home: false },
    { id: 'anniversary', level: 1, home: false },
    { id: 'betterTogether', level: 1, home: true },
  ],
};
const nothing: Choice = { crest: false, badges: false, homeBadges: false, top: [] };

describe('publicProfile', () => {
  it('shows only the name until something is switched on, or with badges off', () => {
    expect(publicProfile('Ola', nothing, all)).toEqual({ name: 'Ola' });
    const on = { crest: true, badges: true, homeBadges: true, top: ['betterTogether'] };
    expect(publicProfile('Ola', on, null)).toEqual({ name: 'Ola' });
  });

  it('shows each group by its own switch', () => {
    expect(publicProfile('Ola', { ...nothing, crest: true }, all)).toEqual({
      name: 'Ola',
      crest: { level: 4 },
    });
    expect(
      publicProfile('Ola', { ...nothing, badges: true, top: ['betterTogether', 'firstPurchase'] }, all),
    ).toEqual({
      name: 'Ola',
      badges: { count: 4, top: [{ id: 'firstPurchase', level: 1, home: false }] },
    });
    expect(publicProfile('Ola', { ...nothing, homeBadges: true }, all)).toEqual({
      name: 'Ola',
      badges: { count: 1, top: [] },
    });
  });

  it('leaves out what is not there: no zero that says something is hidden', () => {
    const empty = { level: 1, badges: [] };
    const on = { crest: false, badges: true, homeBadges: true, top: ['million'] };
    expect(publicProfile('Ola', on, empty)).toEqual({ name: 'Ola' });
    // A private moment picked by hand is not among what can be shown, so it stays out.
    expect(publicProfile('Ola', on, all).badges).toEqual({ count: 5, top: [] });
  });

  it('leaves out a pick of a badge that went, and the crest of someone without one', () => {
    const on = { crest: true, badges: true, homeBadges: false, top: ['hotMonth', 'steelNerves'] };
    expect(publicProfile('Ola', on, all)).toEqual({
      name: 'Ola',
      crest: { level: 4 },
      badges: { count: 4, top: [{ id: 'steelNerves', level: 1, home: false }] },
    });
    expect(publicProfile('Ola', on, { ...all, level: null }).crest).toBeUndefined();
  });

  it('copies nothing but the named fields', () => {
    const more = {
      ...all,
      points: 1312,
      badges: all.badges.map((b) => ({ ...b, on: '2026-01-01' })),
    };
    const on = { crest: true, badges: true, homeBadges: true, top: ['firstPurchase'] };
    expect(JSON.stringify(publicProfile('Ola', on, more))).not.toMatch(/1312|2026/);
  });

  it('picks three, the highest level first, for whoever has not picked', () => {
    expect(firstTop(all.badges, { badges: true, homeBadges: false })).toEqual([
      'investingYears',
      'firstPurchase',
      'steelNerves',
    ]);
    expect(firstTop(all.badges, { badges: false, homeBadges: true })).toEqual(['betterTogether']);
    expect(firstTop([], { badges: true, homeBadges: true })).toEqual([]);
  });
});

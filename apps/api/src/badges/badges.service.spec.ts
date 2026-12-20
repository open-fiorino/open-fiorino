import { describe, expect, it } from 'vitest';
import { visible } from './badges.service.js';
import { BADGE_IDS, BADGES } from './catalogue.js';

describe('who sees a badge in the catalogue, and from when', () => {
  it('adds the account that starts in 2027, and the set with it, on its first day by itself', () => {
    for (const id of ['okiAccount', 'futureSet'] as const) {
      expect(visible(id, 'owner', '2026-12-31'), id).toBe(false);
      expect(visible(id, 'owner', '2027-01-01'), id).toBe(true);
      expect(visible(id, 'viewer', '2030-05-05'), id).toBe(true);
      expect(visible(id, 'child', '2027-01-01'), id).toBe(false);
    }
  });

  it("shows the badge for a child's jar to the child alone, and private ones of the home to adults", () => {
    const day = '2027-01-01';
    expect(visible('childsJar', 'child', day)).toBe(true);
    for (const role of ['owner', 'importer', 'viewer'] as const) {
      expect(visible('childsJar', role, day)).toBe(false);
      expect(BADGE_IDS.filter((id) => !visible(id, role, day))).toEqual(['childsJar']);
    }
    const seen = BADGE_IDS.filter((id) => visible(id, 'child', day) && id !== 'childsJar');
    expect(seen.length).toBeGreaterThan(5);
    expect(seen.every((id) => BADGES[id].home && !BADGES[id].private)).toBe(true);
  });
});

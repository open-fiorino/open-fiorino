import { describe, expect, it } from 'vitest';
import { closestKey, rulesShown, visible } from './badges.service.js';
import { MOMENT_IDS, MOMENTS, RULE_IDS } from './catalogue.js';

describe('who sees what', () => {
  it("shows the moment of a child's jar to the child alone, and private ones of the home to adults", () => {
    expect(visible('childsJar', 'child')).toBe(true);
    for (const role of ['owner', 'importer', 'viewer'] as const) {
      expect(visible('childsJar', role)).toBe(false);
      expect(MOMENT_IDS.filter((id) => !visible(id, role))).toEqual(['childsJar']);
    }
    const seen = MOMENT_IDS.filter((id) => visible(id, 'child') && id !== 'childsJar');
    expect(seen.length).toBeGreaterThan(5);
    expect(seen.every((id) => MOMENTS[id].home && !MOMENTS[id].private)).toBe(true);
  });

  it('shows the rules only to an adult of a home that invests', () => {
    expect(rulesShown('owner', true)).toBe(true);
    expect(rulesShown('viewer', true)).toBe(true);
    expect(rulesShown('owner', false)).toBe(false);
    expect(rulesShown('child', true)).toBe(false);
  });
});

describe('the row of the closest rule', () => {
  it('has a key of a reminder, one for each rule', () => {
    expect(closestKey('spreadRisk')).toBe('rule:spread-risk');
    expect(closestKey('patience')).toBe('rule:patience');
    const keys = RULE_IDS.map(closestKey);
    expect(new Set(keys).size).toBe(RULE_IDS.length);
    for (const key of keys) expect(key).toMatch(/^[a-z]+(:[0-9a-z-]+){1,2}$/);
  });
});

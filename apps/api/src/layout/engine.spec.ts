import { describe, expect, it } from 'vitest';
import { type Choices, choose, type Counts, later, resolve } from './engine.js';

const none: Counts = {
  saving: 0,
  investing: 0,
  loans: 0,
  reports: 0,
  tax: 0,
  business: 0,
};
const on = (s: ReturnType<typeof resolve>) =>
  Object.entries(s)
    .filter(([, v]) => v.on)
    .map(([k]) => k);

describe('resolve', () => {
  it('shows the three pillars and no add-on to a new account without data', () => {
    expect(on(resolve({}, none))).toEqual(['saving', 'investing', 'loans']);
  });

  it('shows the three pillars to a new account that skipped the start, whatever its data', () => {
    expect(on(resolve({}, { ...none, investing: 12, tax: 1 }))).toEqual([
      'saving',
      'investing',
      'loans',
      'tax',
    ]);
  });

  it('keeps on what an account from before pillars has data for', () => {
    expect(on(resolve({}, { ...none, investing: 12, business: 1 }, true))).toEqual(['investing', 'business']);
  });

  it('follows the choice from the start', () => {
    const s = resolve(
      { investing: { on: true, seen: 0 }, saving: { on: false, seen: 0 }, loans: { on: false, seen: 0 } },
      none,
    );
    expect(on(s)).toEqual(['investing']);
  });

  it('proposes a switched off feature once data comes in, and only then', () => {
    const choices = { saving: { on: false, seen: 3 }, investing: { on: true, seen: 0 } };
    expect(resolve(choices, { ...none, saving: 3 }).saving).toEqual({ on: false, propose: false });
    expect(resolve(choices, { ...none, saving: 4 }).saving).toEqual({ on: false, propose: true });
  });

  it('ignores a stored choice of a feature the app no longer has', () => {
    const stored = { chat: { on: true, seen: 2 }, tax: { on: true, seen: 0 } } as Choices;
    const s = resolve(stored, none);
    expect(Object.keys(s)).not.toContain('chat');
    expect(on(s)).toEqual(['saving', 'investing', 'loans', 'tax']);
  });

  it('never leaves a person without a pillar', () => {
    expect(on(resolve({ saving: { on: false, seen: 0 } }, none, true))).toEqual(['investing', 'loans']);
    expect(on(resolve({}, none, true))).toEqual(['saving', 'investing', 'loans']);
  });
});

describe('choose', () => {
  it('remembers how much data there was when switching off', () => {
    const next = choose({}, { ...none, loans: 2 }, { loans: false, saving: true });
    expect(next).toEqual({ loans: { on: false, seen: 2 }, saving: { on: true, seen: 0 } });
  });

  it('drops a stored choice of a feature the app no longer has', () => {
    const stored = { chat: { on: true, seen: 2 }, saving: { on: false, seen: 0 } } as Choices;
    expect(choose(stored, none, { tax: true })).toEqual({
      saving: { on: false, seen: 0 },
      tax: { on: true, seen: 0 },
    });
    expect(later(stored, none, 'saving')).toEqual({ saving: { on: false, seen: 0 } });
  });

  it('refuses to switch off the last pillar', () => {
    const start = choose({}, none, { saving: false, loans: false, investing: true })!;
    expect(choose(start, none, { investing: false })).toBeNull();
    expect(choose({}, none, { saving: false, investing: false, loans: false })).toBeNull();
  });
});

describe('later', () => {
  it('stops the proposal until more data comes in', () => {
    const choices = { saving: { on: false, seen: 0 } };
    const next = later(choices, { ...none, saving: 5 }, 'saving');
    expect(resolve(next, { ...none, saving: 5 }).saving.propose).toBe(false);
    expect(resolve(next, { ...none, saving: 6 }).saving.propose).toBe(true);
  });

  it('leaves a switched on feature alone', () => {
    const choices = { saving: { on: true, seen: 0 } };
    expect(later(choices, { ...none, saving: 5 }, 'saving')).toBe(choices);
  });
});

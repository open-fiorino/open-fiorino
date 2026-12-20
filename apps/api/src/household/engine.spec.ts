import { describe, expect, it } from 'vitest';
import { inviteExpiry, keepsOwner, levelChoices, onLeave } from './engine.js';

const owner = { id: 1, role: 'owner' as const, disabled: false };
const importer = { id: 2, role: 'importer' as const, disabled: false };

describe('keepsOwner', () => {
  it('refuses to demote or revoke the last owner', () => {
    expect(keepsOwner([owner, importer], 1, { role: 'importer' })).toBe(false);
    expect(keepsOwner([owner, importer], 1, 'revoke')).toBe(false);
  });

  it('lets an owner step down once another owner exists', () => {
    expect(keepsOwner([owner, { ...importer, role: 'owner' }], 1, { role: 'viewer' })).toBe(true);
    expect(keepsOwner([owner, importer], 2, { role: 'owner' })).toBe(true);
  });

  it('does not count an owner without access', () => {
    expect(keepsOwner([owner, { ...importer, role: 'owner', disabled: true }], 1, 'revoke')).toBe(false);
  });

  it('allows changes of other people', () => {
    expect(keepsOwner([owner, importer], 2, 'revoke')).toBe(true);
    expect(keepsOwner([owner, importer], 1, { role: 'owner' })).toBe(true);
  });
});

describe('levelChoices', () => {
  it('fixes the owner of the account and adults on shared accounts', () => {
    expect(levelChoices({ id: 1, role: 'owner' }, 1)).toEqual([]);
    expect(levelChoices({ id: 2, role: 'importer' }, null)).toEqual([]);
  });

  it('offers a child at most the balance', () => {
    expect(levelChoices({ id: 3, role: 'child' }, null)).toEqual(['balance', 'hidden']);
    expect(levelChoices({ id: 3, role: 'child' }, 1)).toEqual(['balance', 'hidden']);
  });

  it('offers adults every level on another person’s account', () => {
    expect(levelChoices({ id: 2, role: 'viewer' }, 1)).toEqual(['full', 'balance', 'hidden']);
  });
});

describe('inviteExpiry', () => {
  it('ends seven days later', () => {
    expect(inviteExpiry(new Date('2026-12-22T10:00:00Z'), 7).toISOString()).toBe('2026-12-29T10:00:00.000Z');
  });
});

describe('onLeave', () => {
  const viewer = { id: 3, role: 'viewer' as const, disabled: false };
  const gone = { id: 4, role: 'importer' as const, disabled: true };

  it('takes the household with the last person', () => {
    expect(onLeave([owner], 1)).toEqual({ household: 'goes' });
  });

  it('keeps the household without a successor when someone else still owns it or a member leaves', () => {
    expect(onLeave([owner, importer], 2)).toEqual({ household: 'stays' });
    expect(onLeave([owner, { ...importer, role: 'owner' }], 1)).toEqual({ household: 'stays' });
  });

  it('hands the household only to the successor the owner names, who must have access', () => {
    expect(onLeave([owner, importer, viewer], 1, 3)).toEqual({ owner: 3 });
    expect(onLeave([owner, importer], 1)).toEqual({ error: 'Wskaż osobę, która przejmie dom.' });
    expect(onLeave([owner, importer, gone], 1, 4)).toEqual({
      error: 'Dom może przejąć tylko osoba z dostępem.',
    });
    expect(onLeave([owner, importer], 1, 99)).toEqual({ error: 'Dom może przejąć tylko osoba z dostępem.' });
  });

  it('never passes the household to someone without access', () => {
    expect(onLeave([owner, gone], 1, 4)).toHaveProperty('error');
    expect(onLeave([owner, { ...gone, role: 'owner' as const }], 1)).toHaveProperty('error');
  });
});

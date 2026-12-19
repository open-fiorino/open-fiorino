import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { canChange, levelOf, type Member, type Role, rolesFor, Scope } from './access.js';

const as = (role: Role, id = 1): Member => ({ id, householdId: 10, role });

describe('levelOf', () => {
  it('gives the owner the whole account, whatever is set', () => {
    for (const role of ['owner', 'manager', 'viewer', 'child'] as const) {
      expect(levelOf(as(role), 1, 'hidden')).toBe('full');
    }
  });

  it('shows shared accounts whole to adults and hides them from a child unless chosen', () => {
    expect(levelOf(as('viewer'), null, null)).toBe('full');
    expect(levelOf(as('manager'), null, 'hidden')).toBe('full');
    expect(levelOf(as('child'), null, null)).toBe('hidden');
    expect(levelOf(as('child'), null, 'balance')).toBe('balance');
  });

  it('uses the chosen level on another person’s account, whole by default for adults', () => {
    expect(levelOf(as('manager'), 2, null)).toBe('full');
    expect(levelOf(as('manager'), 2, 'balance')).toBe('balance');
    expect(levelOf(as('owner'), 2, 'hidden')).toBe('hidden');
  });

  it('never lets a child see more than the balance of someone else’s account', () => {
    expect(levelOf(as('child'), 2, 'full')).toBe('balance');
    expect(levelOf(as('child'), 2, null)).toBe('hidden');
  });
});

describe('canChange', () => {
  it('lets writers change shared and own accounts only', () => {
    expect(canChange(as('owner'), null)).toBe(true);
    expect(canChange(as('manager'), 1)).toBe(true);
    expect(canChange(as('owner'), 2)).toBe(false);
  });

  it('never lets a viewer or a child change anything', () => {
    for (const role of ['viewer', 'child'] as const) {
      expect(canChange(as(role), 1)).toBe(false);
      expect(canChange(as(role), null)).toBe(false);
    }
  });
});

describe('rolesFor', () => {
  it('lets everyone read and only writers write unless a route says otherwise', () => {
    expect(rolesFor('GET', undefined)).toContain('child');
    expect(rolesFor('POST', undefined)).toEqual(['owner', 'manager']);
    expect(rolesFor('DELETE', ['viewer'])).toEqual(['viewer']);
  });
});

describe('Scope', () => {
  const scope = new Scope(as('manager'), [
    { kind: 'bank', id: 1, owner: 1, chosen: null },
    { kind: 'bank', id: 2, owner: 2, chosen: 'balance' },
    { kind: 'bank', id: 3, owner: 2, chosen: 'hidden' },
    { kind: 'bank', id: 4, owner: null, chosen: null },
    { kind: 'loan', id: 1, owner: 2, chosen: null },
  ]);

  it('lists ids by what a request needs', () => {
    expect(scope.ids('bank', 'balance')).toEqual([1, 2, 4]);
    expect(scope.ids('bank')).toEqual([1, 4]);
    expect(scope.ids('bank', 'write')).toEqual([1, 4]);
    expect(scope.ids('loan', 'write')).toEqual([]);
  });

  it('lists only accounts the member owns alone, not shared ones', () => {
    expect(scope.own('bank')).toEqual([1]);
    expect(scope.own('loan')).toEqual([]);
  });

  it('answers a hidden or missing account like one that does not exist', () => {
    expect(() => scope.need('bank', 3, 'balance')).toThrow(NotFoundException);
    expect(() => scope.need('bank', 99, 'write')).toThrow(NotFoundException);
  });

  it('refuses changes to a visible account of someone else', () => {
    expect(() => scope.need('bank', 2, 'write')).toThrow(ForbiddenException);
    expect(() => scope.need('loan', 1, 'write')).toThrow(ForbiddenException);
    expect(() => scope.need('bank', 4, 'write')).not.toThrow();
  });

  it('keeps rows of a balance-only account out of sight', () => {
    expect(() => scope.needRow('bank', 2, 'full', 'Nie ma.')).toThrow(NotFoundException);
    expect(() => scope.needRow('bank', undefined, 'full', 'Nie ma.')).toThrow(NotFoundException);
    expect(() => scope.needRow('bank', 1, 'write', 'Nie ma.')).not.toThrow();
  });
});

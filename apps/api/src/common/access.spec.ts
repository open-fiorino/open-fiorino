import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  canChange,
  levelOf,
  lookOnly,
  type Member,
  requireAdult,
  type Role,
  rolesFor,
  Scope,
  Writes,
} from './access.js';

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

describe('lookOnly', () => {
  it('turns writers into viewers and keeps the roles that only look', () => {
    expect(['owner', 'manager', 'viewer', 'child'].map((r) => lookOnly(r as Role))).toEqual([
      'viewer',
      'viewer',
      'viewer',
      'child',
    ]);
  });

  it('leaves a read-only member nothing to change, while seeing the same', () => {
    const member: Member = { id: 1, householdId: 1, role: lookOnly('owner') };
    expect(canChange(member, 1)).toBe(false);
    expect(canChange(member, null)).toBe(false);
    expect(levelOf(member, 2, null)).toBe(levelOf({ ...member, role: 'owner' }, 2, null));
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

  it('narrows to the accounts the member may change', () => {
    const rows = [
      { kind: 'bank' as const, id: 1, owner: 1, chosen: null },
      { kind: 'bank' as const, id: 2, owner: 2, chosen: null },
      { kind: 'bank' as const, id: 3, owner: null, chosen: null },
    ];
    const s = new Scope(as('manager'), rows, [{ id: 10, owner: 2, accountId: null }]);
    expect(s.ids('bank')).toEqual([1, 2, 3]);
    expect(s.changeable.ids('bank')).toEqual([1, 3]);
    expect(s.changeable.level('business', 10)).toBe('hidden');
    expect(new Scope(as('viewer'), rows).changeable.ids('bank', 'balance')).toEqual([]);
  });

  it('keeps whose money when narrowing to what may change', () => {
    const rows = [
      { kind: 'bank' as const, id: 1, owner: 1, chosen: null },
      { kind: 'bank' as const, id: 3, owner: null, chosen: null },
    ];
    expect(new Scope({ ...as('manager'), whose: 'shared' }, rows).changeable.ids('bank')).toEqual([3]);
  });
});

describe('Scope with businesses', () => {
  const rows = [
    { kind: 'bank' as const, id: 1, owner: 1, chosen: null },
    { kind: 'bank' as const, id: 2, owner: 2, chosen: 'balance' as const },
    { kind: 'bank' as const, id: 3, owner: 2, chosen: 'hidden' as const },
    { kind: 'bank' as const, id: 4, owner: 2, chosen: null },
  ];
  const businesses = [
    { id: 10, owner: 1, accountId: 1 },
    { id: 11, owner: 2, accountId: 2 },
    { id: 12, owner: 2, accountId: 3 },
    { id: 13, owner: 2, accountId: null },
  ];

  it('shows a business as its account is seen', () => {
    const s = new Scope(as('manager'), rows, businesses);
    expect(s.level('business', 10)).toBe('full');
    expect(s.level('business', 11)).toBe('balance');
    expect(s.level('business', 12)).toBe('hidden');
    expect(s.level('business', 13)).toBe('full');
    expect(() => s.need('business', 12, 'balance')).toThrow(NotFoundException);
  });

  it('lets only the owner change a business', () => {
    const s = new Scope(as('manager'), rows, businesses);
    expect(s.ids('business', 'write')).toEqual([10]);
    expect(() => s.need('business', 13, 'write')).toThrow(ForbiddenException);
  });

  it('hides a business without an account from a child', () => {
    expect(new Scope(as('child'), rows, businesses).level('business', 13)).toBe('hidden');
  });

  it('keeps business accounts out of the household budget for everyone', () => {
    const s = new Scope(as('manager'), rows, businesses);
    expect(s.ids('bank')).toEqual([1, 4]);
    expect(s.home()).toEqual([4]);
    expect(s.home('balance')).toEqual([4]);
    expect(s.isBusiness(3)).toBe(true);
  });
});

describe('Scope with whose money', () => {
  const rows = [
    { kind: 'bank' as const, id: 1, owner: 1, chosen: null },
    { kind: 'bank' as const, id: 2, owner: 2, chosen: null },
    { kind: 'bank' as const, id: 3, owner: null, chosen: null },
    { kind: 'broker' as const, id: 4, owner: 1, chosen: null },
  ];

  it('narrows lists to the picked person and keeps the whole view for changes', () => {
    const s = new Scope({ ...as('manager'), whose: 2 }, rows);
    expect(s.ids('bank')).toEqual([2]);
    expect(s.own('broker')).toEqual([]);
    expect(s.whole.ids('bank')).toEqual([1, 2, 3]);
    expect(s.whole.own('broker')).toEqual([4]);
    expect(s.whole.member.whose).toBeNull();
  });

  it('keeps only shared accounts for shared', () => {
    expect(new Scope({ ...as('manager'), whose: 'shared' }, rows).ids('bank')).toEqual([3]);
  });

  it('is already whole without a pick', () => {
    const s = new Scope(as('manager'), rows);
    expect(s.whole).toBe(s);
  });
});

describe('Writes', () => {
  class Service {
    calls = 0;
    @Writes()
    async change(_m: Member, value: number) {
      this.calls += value;
    }
    @Writes('owner')
    async household(_m: Member) {
      this.calls += 1;
    }
  }

  it('lets the writers through and refuses whoever only looks, from any caller', async () => {
    const s = new Service();
    await s.change(as('owner'), 1);
    await s.change(as('manager'), 2);
    expect(s.calls).toBe(3);
    for (const role of ['viewer', 'child'] as const) {
      await expect(s.change(as(role), 5)).rejects.toThrow(ForbiddenException);
    }
    expect(s.calls).toBe(3);
  });

  it('narrows to the roles given', async () => {
    const s = new Service();
    await expect(s.household(as('manager'))).rejects.toThrow('To zmienia tylko właściciel domu.');
    await s.household(as('owner'));
    expect(s.calls).toBe(1);
  });
});

describe('requireAdult', () => {
  it('lets adults through and stops a child', () => {
    for (const role of ['owner', 'manager', 'viewer'] as const)
      expect(() => requireAdult(as(role))).not.toThrow();
    expect(() => requireAdult(as('child'))).toThrow(ForbiddenException);
  });
});

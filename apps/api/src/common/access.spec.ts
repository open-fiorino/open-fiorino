import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  canChange,
  canShare,
  canUpload,
  Imports,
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
    for (const role of ['owner', 'importer', 'viewer', 'child'] as const) {
      expect(levelOf(as(role), 1, 'hidden')).toBe('full');
    }
  });

  it('shows shared accounts whole to adults and hides them from a child unless chosen', () => {
    expect(levelOf(as('viewer'), null, null)).toBe('full');
    expect(levelOf(as('importer'), null, 'hidden')).toBe('full');
    expect(levelOf(as('child'), null, null)).toBe('hidden');
    expect(levelOf(as('child'), null, 'balance')).toBe('balance');
  });

  it('uses the chosen level on another person’s account, whole by default for adults', () => {
    expect(levelOf(as('importer'), 2, null)).toBe('full');
    expect(levelOf(as('importer'), 2, 'balance')).toBe('balance');
    expect(levelOf(as('owner'), 2, 'hidden')).toBe('hidden');
  });

  it('never lets a child see more than the balance of someone else’s account', () => {
    expect(levelOf(as('child'), 2, 'full')).toBe('balance');
    expect(levelOf(as('child'), 2, null)).toBe('hidden');
  });
});

describe('what a role may do with an account', () => {
  it('lets the administrator change every account seen in full, and nobody else any', () => {
    expect(canChange(as('owner'), 'full')).toBe(true);
    expect(canChange(as('owner'), 'balance')).toBe(false);
    expect(canChange(as('owner'), 'hidden')).toBe(false);
    for (const role of ['importer', 'viewer', 'child'] as const)
      expect(canChange(as(role), 'full'), role).toBe(false);
  });

  it('lets an importer upload to own and shared accounts only', () => {
    expect(canUpload(as('importer'), 1, 'full')).toBe(true);
    expect(canUpload(as('importer'), null, 'full')).toBe(true);
    expect(canUpload(as('importer'), 2, 'full')).toBe(false);
    expect(canUpload(as('owner'), 2, 'full')).toBe(true);
    expect(canUpload(as('owner'), 2, 'balance')).toBe(false);
    for (const role of ['viewer', 'child'] as const) expect(canUpload(as(role), 1, 'full')).toBe(false);
  });

  it('leaves who sees an account to its owner, of a shared one to the administrator', () => {
    expect(canShare(as('owner'), 2)).toBe(false);
    expect(canShare(as('owner'), null)).toBe(true);
    expect(canShare(as('importer'), 1)).toBe(true);
    expect(canShare(as('importer'), null)).toBe(false);
    expect(canShare(as('viewer'), 1)).toBe(false);
  });
});

describe('lookOnly', () => {
  it('turns whoever changes or uploads into viewers and keeps the roles that only look', () => {
    expect(['owner', 'importer', 'viewer', 'child'].map((r) => lookOnly(r as Role))).toEqual([
      'viewer',
      'viewer',
      'viewer',
      'child',
    ]);
  });

  it('leaves a read-only member nothing to change, while seeing the same', () => {
    const member: Member = { id: 1, householdId: 1, role: lookOnly('owner') };
    expect(canChange(member, 'full')).toBe(false);
    expect(canUpload(member, 1, 'full')).toBe(false);
    expect(levelOf(member, 2, null)).toBe(levelOf({ ...member, role: 'owner' }, 2, null));
  });
});

describe('rolesFor', () => {
  it('lets everyone read and only writers write unless a route says otherwise', () => {
    expect(rolesFor('GET', undefined)).toContain('child');
    expect(rolesFor('POST', undefined)).toEqual(['owner']);
    expect(rolesFor('DELETE', ['viewer'])).toEqual(['viewer']);
  });
});

describe('Scope', () => {
  const accounts = [
    { kind: 'bank' as const, id: 1, owner: 1, chosen: null },
    { kind: 'bank' as const, id: 2, owner: 2, chosen: 'balance' as const },
    { kind: 'bank' as const, id: 3, owner: 2, chosen: 'hidden' as const },
    { kind: 'bank' as const, id: 4, owner: null, chosen: null },
    { kind: 'loan' as const, id: 1, owner: 2, chosen: null },
  ];
  const scope = new Scope(as('importer'), accounts);
  const admin = new Scope(as('owner'), accounts);

  it('lists ids by what a request needs', () => {
    expect(scope.ids('bank', 'balance')).toEqual([1, 2, 4]);
    expect(scope.ids('bank')).toEqual([1, 4]);
    expect(scope.ids('bank', 'write')).toEqual([]);
    expect(scope.ids('bank', 'upload')).toEqual([1, 4]);
    expect(scope.ids('loan', 'upload')).toEqual([]);
    expect(admin.ids('bank', 'write')).toEqual([1, 4]);
    expect(admin.ids('bank', 'share')).toEqual([1, 4]);
    expect(admin.ids('loan', 'write')).toEqual([1]);
    expect(admin.ids('loan', 'share')).toEqual([]);
  });

  it('lists only accounts the member owns alone, not shared ones', () => {
    expect(scope.own('bank')).toEqual([1]);
    expect(scope.own('loan')).toEqual([]);
  });

  it('lists the shared accounts apart', () => {
    expect(scope.shared('bank')).toEqual([4]);
    expect(scope.shared('loan')).toEqual([]);
  });

  it('answers a hidden or missing account like one that does not exist', () => {
    expect(() => scope.need('bank', 3, 'balance')).toThrow(NotFoundException);
    expect(() => scope.need('bank', 99, 'write')).toThrow(NotFoundException);
  });

  it('says why a visible account cannot be changed', () => {
    expect(() => admin.need('bank', 2, 'write')).toThrow('Widzisz tylko saldo tego konta');
    expect(() => admin.need('bank', 3, 'write')).toThrow(NotFoundException);
    expect(() => admin.need('loan', 1, 'share')).toThrow('O tym decyduje tylko właściciel konta.');
    expect(() => admin.need('loan', 1, 'write')).not.toThrow();
    expect(() => scope.need('bank', 1, 'write')).toThrow('importować i pobierać');
    expect(() => scope.need('loan', 1, 'upload')).toThrow(ForbiddenException);
    expect(() => scope.need('bank', 4, 'upload')).not.toThrow();
  });

  it('keeps rows of a balance-only account out of sight', () => {
    expect(() => scope.needRow('bank', 2, 'full', 'bank.noTransaction')).toThrow(NotFoundException);
    expect(() => scope.needRow('bank', undefined, 'full', 'bank.noTransaction')).toThrow(NotFoundException);
    expect(() => scope.needRow('bank', 1, 'upload', 'bank.noTransaction')).not.toThrow();
    expect(() => scope.needRow('bank', 1, 'write', 'bank.noTransaction')).toThrow(ForbiddenException);
  });

  it('takes only own and shared accounts for the ones a file without a number could mean', () => {
    expect([1, 2, 3, 4].filter((id) => admin.likely('bank', id))).toEqual([1, 4]);
    expect(admin.likely('loan', 1)).toBe(false);
    expect(scope.likely('bank', 4)).toBe(true);
    expect(new Scope(as('viewer'), accounts).likely('bank', 1)).toBe(false);
  });

  it('narrows to the accounts the member may change', () => {
    const rows = [
      { kind: 'bank' as const, id: 1, owner: 1, chosen: null },
      { kind: 'bank' as const, id: 2, owner: 2, chosen: 'balance' as const },
      { kind: 'bank' as const, id: 3, owner: null, chosen: null },
    ];
    const businesses = [{ id: 10, owner: 2, accountId: 2 }];
    const s = new Scope(as('owner'), rows, businesses);
    expect(s.ids('bank', 'balance')).toEqual([1, 2, 3]);
    expect(s.changeable.ids('bank', 'balance')).toEqual([1, 3]);
    expect(s.changeable.level('business', 10)).toBe('hidden');
    expect(new Scope(as('importer'), rows).changeable.ids('bank')).toEqual([]);
    expect(new Scope(as('viewer'), rows).changeable.ids('bank', 'balance')).toEqual([]);
  });

  it('keeps whose money when narrowing to what may change', () => {
    const rows = [
      { kind: 'bank' as const, id: 1, owner: 1, chosen: null },
      { kind: 'bank' as const, id: 3, owner: null, chosen: null },
    ];
    expect(new Scope({ ...as('owner'), whose: 'shared' }, rows).changeable.ids('bank')).toEqual([3]);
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
    const s = new Scope(as('importer'), rows, businesses);
    expect(s.level('business', 10)).toBe('full');
    expect(s.level('business', 11)).toBe('balance');
    expect(s.level('business', 12)).toBe('hidden');
    expect(s.level('business', 13)).toBe('full');
    expect(() => s.need('business', 12, 'balance')).toThrow(NotFoundException);
    expect(s.seen('business', 11)).toBe('balance');
    expect(() => s.seen('business', 12)).toThrow(NotFoundException);
  });

  it('lets the administrator change a business seen in full', () => {
    const s = new Scope(as('owner'), rows, businesses);
    expect(s.ids('business', 'write')).toEqual([10, 13]);
    expect(() => s.need('business', 11, 'write')).toThrow(ForbiddenException);
    expect(new Scope(as('importer'), rows, businesses).ids('business', 'write')).toEqual([]);
  });

  it('hides a business without an account from a child', () => {
    expect(new Scope(as('child'), rows, businesses).level('business', 13)).toBe('hidden');
  });

  it('keeps business accounts out of the household budget for everyone', () => {
    const s = new Scope(as('importer'), rows, businesses);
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
    const s = new Scope({ ...as('importer'), whose: 2 }, rows);
    expect(s.ids('bank')).toEqual([2]);
    expect(s.own('broker')).toEqual([]);
    expect(s.whole.ids('bank')).toEqual([1, 2, 3]);
    expect(s.whole.own('broker')).toEqual([4]);
    expect(s.whole.member.whose).toBeNull();
  });

  it('keeps only shared accounts for shared', () => {
    expect(new Scope({ ...as('importer'), whose: 'shared' }, rows).ids('bank')).toEqual([3]);
  });

  it('is already whole without a pick', () => {
    const s = new Scope(as('importer'), rows);
    expect(s.whole).toBe(s);
  });
});

describe('Writes and Imports', () => {
  class Service {
    calls: string[] = [];
    @Writes()
    async change(m: Member) {
      this.calls.push(`change ${m.role}`);
    }
    @Imports()
    async upload(m: Member) {
      this.calls.push(`upload ${m.role}`);
    }
  }

  it('let through only their roles, from any caller, and say why not', async () => {
    const s = new Service();
    await s.change(as('owner'));
    await s.upload(as('owner'));
    await s.upload(as('importer'));
    await expect(s.change(as('importer'))).rejects.toThrow('importować i pobierać');
    for (const role of ['viewer', 'child'] as const) {
      await expect(s.change(as(role))).rejects.toThrow('tylko oglądać');
      await expect(s.upload(as(role))).rejects.toThrow(ForbiddenException);
    }
    expect(s.calls).toEqual(['change owner', 'upload owner', 'upload importer']);
  });
});

describe('requireAdult', () => {
  it('lets adults through and stops a child', () => {
    for (const role of ['owner', 'importer', 'viewer'] as const)
      expect(() => requireAdult(as(role))).not.toThrow();
    expect(() => requireAdult(as('child'))).toThrow(ForbiddenException);
  });
});

import type { Level, Role } from '../common/access.js';

export interface MemberRow {
  id: number;
  role: Role;
  disabled: boolean;
}

/** After the change, someone with access still owns the household. */
export function keepsOwner(members: MemberRow[], id: number, change: { role: Role } | 'revoke'): boolean {
  return members.some((m) => {
    if (m.id !== id) return m.role === 'owner' && !m.disabled;
    return change !== 'revoke' && change.role === 'owner' && !m.disabled;
  });
}

/**
 * Levels that may be chosen for a person on an account of `owner` (null: shared). Empty: fixed, because
 * the owner always sees their account in full and adults always see shared ones in full.
 */
export function levelChoices(person: { id: number; role: Role }, owner: number | null): Level[] {
  if (person.id === owner) return [];
  if (person.role === 'child') return ['balance', 'hidden'];
  if (owner === null) return [];
  return ['full', 'balance', 'hidden'];
}

/** The invitation link expires this many days after it was made. */
export function inviteExpiry(now: Date, days: number): Date {
  return new Date(now.getTime() + days * 86_400_000);
}

import type { Role } from '../../core/auth';
import { plural } from '../../ui';
import { tr } from '../../core/i18n';

export type Level = 'full' | 'balance' | 'hidden';
export type Kind = 'bank' | 'broker' | 'loan';

export interface Person {
  id: number;
  name: string;
  email: string;
  role: Role;
  disabled: boolean;
  you: boolean;
  tone: number;
}

export interface Invite {
  id: number;
  email: string;
  role: Role;
  expiresAt: string;
}

export interface Overview {
  household: string;
  people: Person[];
  invites: Invite[];
  defaultLevel: Level;
  whose: number | 'shared' | null;
}

export interface AccountLevels {
  kind: Kind;
  id: number;
  name: string;
  owner: number | null;
  currency: string | null;
  balance: number | null;
  canChange: boolean;
  levels: { userId: number; level: Level; choices: Level[] }[];
}

export interface Visibility {
  people: Person[];
  accounts: AccountLevels[];
}

export interface Preview {
  person: { id: number; name: string; role: Role };
  total: number;
  accounts: {
    kind: Kind;
    id: number;
    name: string;
    level: Level;
    balance: number | null;
    currency: string | null;
  }[];
  envelopes: string[];
  jars: string[];
}

export const ROLE_NAMES: Record<Role, string> = {
  owner: tr('household.owner'),
  manager: tr('household.manager'),
  viewer: tr('household.viewer'),
  child: tr('household.child'),
};

/** What each role may do, in the words of the people list and the invitation. */
export const ROLE_CAN: Record<Role, string> = {
  owner: tr('household.ownerCan'),
  manager: tr('household.managerCan'),
  viewer: tr('household.viewerCan'),
  child: tr('household.viewerCan'),
};

export const INVITE_ROLES: { value: Role; label: string; note: string }[] = [
  { value: 'manager', label: tr('household.manager'), note: tr('household.managerNote') },
  { value: 'viewer', label: tr('household.viewer'), note: tr('household.viewerNote') },
  { value: 'child', label: tr('household.child'), note: tr('household.childNote') },
];

export const LEVEL_NAMES: Record<Level, string> = {
  full: tr('household.fullView'),
  balance: tr('household.levelBalance'),
  hidden: tr('household.hidden'),
};

export const KIND_NAMES: Record<Kind, string> = {
  bank: tr('household.bankAccount'),
  broker: tr('household.brokerAccount'),
  loan: tr('common.loan'),
};

/** One line about what a person sees of the accounts listed: "Wszystko" or the count at each level. */
export function seesLine(accounts: AccountLevels[], personId: number): string {
  const count: Record<Level, number> = { full: 0, balance: 0, hidden: 0 };
  for (const a of accounts) {
    const l = a.levels.find((x) => x.userId === personId);
    if (l) count[l.level]++;
  }
  if (!accounts.length) return tr('household.noAccountsYet');
  if (count.full === accounts.length) return tr('household.allInFull');
  if (count.hidden === accounts.length) return tr('household.noAccount');
  const parts = [
    count.full && tr('household.fullCount', { count: plural(count.full, 'household.accountCount') }),
    count.balance && tr('household.balanceCount', { count: plural(count.balance, 'household.accountCount') }),
    count.hidden && tr('household.hiddenCount', { hidden: count.hidden }),
  ];
  return parts.filter(Boolean).join(', ');
}

/** The link that lets the invited person in; only the server knows its hash. */
export const inviteLink = (origin: string, token: string) => `${origin}/invite/${token}`;

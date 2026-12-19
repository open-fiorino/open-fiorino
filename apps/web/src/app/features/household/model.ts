import type { Role } from '../../core/auth';
import { plural } from '../../ui';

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
  owner: 'Właściciel',
  manager: 'Współzarządza',
  viewer: 'Tylko podgląd',
  child: 'Dziecko',
};

/** What each role may do, in the words of the people list and the invitation. */
export const ROLE_CAN: Record<Role, string> = {
  owner: 'Wszystko, także zapraszać i nadawać role',
  manager: 'Budżet, koperty, swoje i wspólne konta',
  viewer: 'Tylko oglądać',
  child: 'Tylko oglądać',
};

export const INVITE_ROLES: { value: Role; label: string; note: string }[] = [
  { value: 'manager', label: 'Współzarządza', note: 'Zmienia budżet, koperty i wspólne konta' },
  { value: 'viewer', label: 'Tylko podgląd', note: 'Ogląda, niczego nie zmienia' },
  { value: 'child', label: 'Dziecko', note: 'Widzi tylko swoje konta, koperty i skarbonki' },
];

export const LEVEL_NAMES: Record<Level, string> = {
  full: 'Pełny podgląd',
  balance: 'Tylko saldo',
  hidden: 'Ukryte',
};

export const KIND_NAMES: Record<Kind, string> = {
  bank: 'Konto',
  broker: 'Rachunek maklerski',
  loan: 'Kredyt',
};

/** One line about what a person sees of the accounts listed: "Wszystko" or the count at each level. */
export function seesLine(accounts: AccountLevels[], personId: number): string {
  const count: Record<Level, number> = { full: 0, balance: 0, hidden: 0 };
  for (const a of accounts) {
    const l = a.levels.find((x) => x.userId === personId);
    if (l) count[l.level]++;
  }
  if (!accounts.length) return 'Jeszcze nie ma kont';
  if (count.full === accounts.length) return 'Wszystkie konta w całości';
  if (count.hidden === accounts.length) return 'Żadnego konta';
  const parts = [
    count.full && `${plural(count.full, 'konto', 'konta', 'kont')} w całości`,
    count.balance && `${plural(count.balance, 'konto', 'konta', 'kont')} tylko saldo`,
    count.hidden && `ukryte: ${count.hidden}`,
  ];
  return parts.filter(Boolean).join(', ');
}

/** The link that lets the invited person in; only the server knows its hash. */
export const inviteLink = (origin: string, token: string) => `${origin}/zaproszenie/${token}`;

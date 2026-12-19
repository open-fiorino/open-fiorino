import { ForbiddenException, Injectable, NotFoundException, SetMetadata } from '@nestjs/common';
import { Db } from '../db/db.service.js';

export const ROLES = ['owner', 'manager', 'viewer', 'child'] as const;
export type Role = (typeof ROLES)[number];
export type Level = 'full' | 'balance' | 'hidden';
export type Kind = 'bank' | 'broker' | 'loan';
/** What a request needs of an account: its balance, everything in it, or the right to change it. */
export type Need = 'balance' | 'full' | 'write';

/** The signed-in person as far as access goes. */
export interface Member {
  id: number;
  householdId: number;
  role: Role;
}

/** Roles that may add and change data; the others only look. */
export const WRITERS: readonly Role[] = ['owner', 'manager'];

/** Roles allowed on a route. Without it: everyone may read (GET), only `WRITERS` may write. */
export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export const EVERYONE = ROLES;

export function rolesFor(method: string, declared: readonly Role[] | undefined): readonly Role[] {
  return declared ?? (method === 'GET' || method === 'HEAD' ? ROLES : WRITERS);
}

export function mayWrite(m: Member): boolean {
  return WRITERS.includes(m.role);
}

export function requireWrite(m: Member): void {
  if (!mayWrite(m)) throw new ForbiddenException('Twoja rola w domu pozwala tylko oglądać.');
}

/**
 * Level of one account for a member. `owner` null: shared. `chosen`: the level set for this person.
 * Own and shared accounts are whole for adults; a child sees at most the balance, hidden unless chosen.
 */
export function levelOf(m: Member, owner: number | null, chosen: Level | null): Level {
  if (owner === m.id) return 'full';
  if (m.role === 'child') return chosen === 'full' ? 'balance' : (chosen ?? 'hidden');
  if (owner === null) return 'full';
  return chosen ?? 'full';
}

/** Only the owner changes an own account; shared ones every writer of the household. */
export function canChange(m: Member, owner: number | null): boolean {
  return mayWrite(m) && (owner === null || owner === m.id);
}

const TABLE: Record<Kind, string> = { bank: 'bank_accounts', broker: 'broker_accounts', loan: 'loans' };
const COLUMN: Record<Kind, string> = {
  bank: 'bank_account_id',
  broker: 'broker_account_id',
  loan: 'loan_id',
};
const MISSING: Record<Kind, string> = {
  bank: 'Nie ma takiego konta.',
  broker: 'Nie ma takiego rachunku.',
  loan: 'Nie ma takiego kredytu.',
};

interface Row {
  kind: Kind;
  id: number;
  owner: number | null;
  chosen: Level | null;
}

/** What one member may see and change in the household, read once per request. */
export class Scope {
  private readonly levels = new Map<string, { level: Level; write: boolean; own: boolean }>();

  constructor(
    readonly member: Member,
    rows: Row[],
  ) {
    for (const r of rows) {
      const level = levelOf(member, r.owner, r.chosen);
      if (level !== 'hidden') {
        this.levels.set(`${r.kind}:${r.id}`, {
          level,
          write: canChange(member, r.owner),
          own: r.owner === member.id,
        });
      }
    }
  }

  get householdId(): number {
    return this.member.householdId;
  }

  /** Whether a row stamped with a person's id (an upload, a token) is the member's own. */
  mine(userId: number | null): boolean {
    return userId === this.member.id;
  }

  /** `hidden` also for accounts of other households and ids that do not exist. */
  level(kind: Kind, id: number): Level {
    return this.levels.get(`${kind}:${id}`)?.level ?? 'hidden';
  }

  allows(kind: Kind, id: number, need: Need): boolean {
    const a = this.levels.get(`${kind}:${id}`);
    if (!a) return false;
    if (need === 'write') return a.write;
    return need === 'balance' || a.level === 'full';
  }

  /** Ids of the accounts of a kind the member may use for `need`. */
  ids(kind: Kind, need: Need = 'full'): number[] {
    const out: number[] = [];
    for (const [key] of this.levels) {
      const [k, id] = key.split(':');
      if (k === kind && this.allows(kind, Number(id), need)) out.push(Number(id));
    }
    return out;
  }

  /** Ids of the accounts of a kind the member owns alone, e.g. for a personal tax return. */
  own(kind: Kind): number[] {
    return [...this.levels]
      .filter(([key, a]) => a.own && key.startsWith(`${kind}:`))
      .map(([key]) => Number(key.split(':')[1]));
  }

  /** Throws unless allowed. A hidden account answers like a missing one, so its existence stays secret. */
  need(kind: Kind, id: number, need: Need): void {
    if (this.allows(kind, id, need)) return;
    if (need === 'write' && this.level(kind, id) !== 'hidden') {
      throw new ForbiddenException(
        mayWrite(this.member)
          ? 'To konto zmienia tylko jego właściciel.'
          : 'Twoja rola w domu pozwala tylko oglądać.',
      );
    }
    throw new NotFoundException(MISSING[kind]);
  }

  /**
   * For one row of an account (a transaction, an operation, a loan change): it is seen only with the
   * account in full, so anything less answers `missing`. `write` then also needs the right to change it.
   */
  needRow(kind: Kind, accountId: number | undefined, need: 'full' | 'write', missing: string): void {
    if (accountId === undefined || !this.allows(kind, accountId, 'full'))
      throw new NotFoundException(missing);
    if (need === 'write') this.need(kind, accountId, 'write');
  }
}

/** The one place that decides who sees what. Services ask it instead of checking an owner themselves. */
@Injectable()
export class Access {
  constructor(private readonly db: Db) {}

  async scope(m: Member): Promise<Scope> {
    const part = (kind: Kind) =>
      `SELECT '${kind}' AS kind, a.id, a.user_id AS owner, l.level AS chosen FROM ${TABLE[kind]} a
       LEFT JOIN account_access l ON l.${COLUMN[kind]} = a.id AND l.user_id = $2
       WHERE a.household_id = $1`;
    const rows = await this.db.query<Row>(
      (['bank', 'broker', 'loan'] as const).map(part).join(' UNION ALL '),
      [m.householdId, m.id],
    );
    return new Scope(m, rows);
  }
}

/** SQL: person `user` (a column or `$n`) is the administrator, the first account on the server. */
export const serverAdmin = (user: string) => `${user} = (SELECT min(id) FROM users)`;

/** SQL: person `user` may see feedback `f`: public ones on the server, own ones, and all as administrator. */
export const seesFeedback = (f: string, user: string) =>
  `(${f}.public OR ${f}.user_id = ${user} OR ${serverAdmin(user)})`;

/** SQL: row with person column `column` belongs to person `user` alone, e.g. a chat; nobody else sees it. */
export const personal = (column: string, user: string) => `${column} = ${user}`;

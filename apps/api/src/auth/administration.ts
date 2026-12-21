import { Injectable } from '@nestjs/common';
import type { Role } from '../common/access.js';
import { Db } from '../db/db.service.js';
import { AuthService } from './auth.service.js';
import { note } from './journal.js';

export interface Account {
  id: number;
  email: string;
  name: string;
  householdId: number;
  household: string;
  role: Role;
  twoFactor: boolean;
  /** Access was withdrawn in the home. */
  disabled: boolean;
  /** Of the sessions still open. */
  lastUsedAt: Date | null;
}

/**
 * What the administrator of the server does from the command line (`src/cli`). No route leads here: whoever may run
 * the command has the whole database anyway.
 */
@Injectable()
export class Administration {
  constructor(
    private readonly db: Db,
    private readonly auth: AuthService,
  ) {}

  accounts(): Promise<Account[]> {
    return this.db.query<Account>(
      `SELECT u.id, u.email, u.name, h.id AS "householdId", h.name AS household, u.role,
              u.totp_secret IS NOT NULL AS "twoFactor", u.disabled_at IS NOT NULL AS disabled,
              (SELECT max(s.used_at) FROM sessions s WHERE s.user_id = u.id) AS "lastUsedAt"
       FROM users u JOIN households h ON h.id = u.household_id ORDER BY u.id`,
    );
  }

  async turnOffTwoFactor(userId: number): Promise<void> {
    await this.auth.removeTwoFactor(userId);
    note('two-step sign-in turned off by the administrator of the server', userId);
  }
}

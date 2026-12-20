import { Injectable, Module } from '@nestjs/common';
import type { Member } from '../common/access.js';
import { Db } from '../db/db.service.js';

/** Notes what a person did that no other table says: opened a summary or made a copy. */
@Injectable()
export class Deeds {
  constructor(private readonly db: Db) {}

  async did(m: Pick<Member, 'id' | 'householdId'>, deed: string, key = ''): Promise<void> {
    await this.db.query(
      `WITH new AS (INSERT INTO badge_deeds (household_id, user_id, deed, key) VALUES ($1, $2, $3, $4)
                    ON CONFLICT DO NOTHING RETURNING household_id)
       UPDATE households SET changed_at = now() WHERE id IN (SELECT household_id FROM new)`,
      [m.householdId, m.id, deed, key],
    );
  }
  async undone(m: Pick<Member, 'id'>, deed: string): Promise<void> {
    await this.db.query('DELETE FROM badge_deeds WHERE user_id = $1 AND deed = $2', [m.id, deed]);
  }
}

@Module({ providers: [Deeds], exports: [Deeds] })
export class DeedsModule {}

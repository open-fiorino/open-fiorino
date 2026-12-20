import { Injectable } from '@nestjs/common';
import { Access, type Member, Writes } from '../common/access.js';
import { today } from '../common/dates.js';
import { Db } from '../db/db.service.js';
import { type Goal, outlook, paceOf } from './goal.js';
import { InvestmentsService } from './investments.service.js';

/** The investment goal of a home. Everybody sees it against the investments they see. */
@Injectable()
export class GoalService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly investments: InvestmentsService,
  ) {}

  async get(m: Member) {
    // A child knows only of envelopes and jars made for them, so not of a goal of the home either.
    if (m.role === 'child') return { goal: null, value: 0, pace: null, silent: [], outlook: null };
    const [scope, goal] = await Promise.all([this.access.scope(m), this.goal(m.householdId)]);
    const { value, flows, since, silent } = await this.investments.deposits(scope.whole);
    const pace = flows && since ? paceOf(flows, since, today()) : null;
    return {
      goal,
      value,
      pace,
      /** Accounts whose history has no deposits, so the pace is not known. */
      silent,
      outlook: goal && outlook(value, pace?.monthly ?? null, goal, today()),
    };
  }

  /** null removes the goal. */
  @Writes()
  async set(m: Member, g: Goal | null): Promise<void> {
    if (!g) {
      await this.db.query('DELETE FROM investment_goals WHERE household_id = $1', [m.householdId]);
      return;
    }
    await this.db.query(
      `INSERT INTO investment_goals (household_id, amount, month, monthly, yearly) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (household_id) DO UPDATE SET amount = excluded.amount, month = excluded.month,
         monthly = excluded.monthly, yearly = excluded.yearly`,
      [m.householdId, g.amount, `${g.month}-01`, g.monthly, g.yearly],
    );
  }

  private async goal(householdId: number): Promise<Goal | null> {
    const row = await this.db.one<Goal>(
      `SELECT amount, to_char(month, 'YYYY-MM') AS month, monthly, yearly FROM investment_goals WHERE household_id = $1`,
      [householdId],
    );
    return row ?? null;
  }
}

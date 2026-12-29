import { BadRequestException, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Member, originHidden, seesHomeBills, seesPersonal } from '../common/access.js';
import { Db } from '../db/db.service.js';
import { type Choices, choose, type Counts, FEATURES, type FeatureId, later, resolve } from './engine.js';
import { problem } from '../i18n/texts.js';
import { type Budget, paysBills } from '../savings/engine.js';

const Card = z.string().regex(/^[a-z0-9-]{1,40}$/);
export const Dashboard = z.object({
  order: z.array(Card).max(40),
  hidden: z.array(Card).max(40),
});
export type Dashboard = z.infer<typeof Dashboard>;
export const FeaturesPatch = z.partialRecord(z.enum(FEATURES), z.boolean());
export const FeatureParam = z.enum(FEATURES);

interface Row {
  features: Choices;
  dashboard: Dashboard | null;
  fromData: boolean;
}

/** Which pillars and add-ons a person uses and how the dashboard is laid out; personal, kept per account. */
@Injectable()
export class LayoutService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
  ) {}

  async get(m: Member) {
    const [row, counts, saving, prefs] = await Promise.all([
      this.row(m),
      this.counts(m),
      this.saving(m),
      this.db.one<{ off: boolean }>('SELECT off FROM badge_prefs WHERE user_id = $1', [m.id]),
    ]);
    return {
      features: resolve(row.features, counts, row.fromData),
      dashboard: row.dashboard,
      saving,
      badges: !prefs?.off,
    };
  }

  async setFeatures(m: Member, patch: Partial<Record<FeatureId, boolean>>) {
    const [row, counts] = await Promise.all([this.row(m), this.counts(m)]);
    const next = choose(row.features, counts, patch, row.fromData);
    if (!next) throw new BadRequestException(problem('layout.keepOnePillar'));
    await this.save(m, 'features', next);
    return this.get(m);
  }

  async later(m: Member, id: FeatureId) {
    const [row, counts] = await Promise.all([this.row(m), this.counts(m)]);
    const next = later(row.features, counts, id);
    await this.save(m, 'features', next);
    return this.get(m);
  }

  async setDashboard(m: Member, dashboard: Dashboard | null) {
    await this.save(m, 'dashboard', dashboard);
    return this.get(m);
  }

  /** What of the saving methods has an entry in the menu: the budget in use, jars and payments when they are on. */
  private async saving(m: Member): Promise<{ budget: Budget; jars: boolean; bills: boolean }> {
    const row = await this.db.one<{ budget: Budget; jars: boolean; bills: boolean }>(
      'SELECT budget, jars, bills FROM saving_methods WHERE household_id = $1',
      [m.householdId],
    );
    return row ? { ...row, bills: paysBills(row) } : { budget: 'envelopes', jars: false, bills: true };
  }

  private async row(m: Member): Promise<Row> {
    return (
      (await this.db.one<Row>(
        'SELECT features, dashboard, from_data AS "fromData" FROM user_layout WHERE user_id = $1',
        [m.id],
      )) ?? { features: {}, dashboard: null, fromData: false }
    );
  }

  private async save(m: Member, column: 'features' | 'dashboard', value: unknown) {
    await this.db.query(
      `INSERT INTO user_layout (user_id, ${column}) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET ${column} = EXCLUDED.${column}`,
      [m.id, value === null ? null : JSON.stringify(value)],
    );
  }

  /** How much data each feature has for this person; it only grows as data comes in. */
  private async counts(m: Member): Promise<Counts> {
    const s = (await this.access.scope(m)).whole;
    const row = await this.db.one<Omit<Counts, 'reports'>>(
      `SELECT
         cardinality($2::bigint[])
           + (SELECT count(*) FROM bank_tx WHERE account_id = ANY($3::bigint[]))
           + (SELECT count(*) FROM envelopes e WHERE household_id = $1 AND ${seesPersonal('e.user_id', m)})
           + (SELECT count(*) FROM jars j WHERE household_id = $1 AND ${seesPersonal('j.user_id', m)})
           + (SELECT count(*) FROM bills b WHERE household_id = $1 AND status = 'active' AND NOT ${originHidden('b', '$8')}
                AND (account_id IS NULL AND ${seesHomeBills(m)} OR account_id = ANY($3::bigint[]))) AS saving,
         cardinality($4::bigint[])
           + (SELECT count(*) FROM broker_ops WHERE account_id = ANY($5::bigint[])) AS investing,
         cardinality($6::bigint[]) + cardinality($7::bigint[]) AS loans,
         cardinality($7::bigint[]) AS business,
         (SELECT count(*) FROM tax_years WHERE user_id = $8)
           + (SELECT count(*) FROM tax_losses WHERE user_id = $8) AS tax`,
      [
        m.householdId,
        s.home('balance'),
        s.home('full'),
        s.ids('broker', 'balance'),
        s.ids('broker', 'full'),
        s.ids('loan', 'balance'),
        s.ids('business', 'balance'),
        m.id,
      ],
    );
    return { ...(row as Omit<Counts, 'reports'>), reports: 0 };
  }
}

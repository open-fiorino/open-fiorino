import { Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { BillsService } from '../bills/bills.service.js';
import { Access, mayImport, type Member, personal, seenTx } from '../common/access.js';
import { addDays, today } from '../common/dates.js';
import { day } from '../common/zod.js';
import { OLD_STATEMENT_DAYS } from '../dashboard/engine.js';
import { Db } from '../db/db.service.js';
import { DepositsService } from '../deposits/deposits.service.js';
import { EnvelopesService } from '../envelopes/envelopes.service.js';
import { AlertsService } from '../investments/alerts.service.js';
import { LayoutService } from '../layout/layout.service.js';
import { paysBills } from '../savings/engine.js';
import { SavingsService } from '../savings/savings.service.js';
import { rulesFor } from '../tax/rules.js';
import {
  bankReminders,
  depositReminders,
  due,
  envelopeReminders,
  ikeReminder,
  KINDS,
  type Mark,
  ofMethod,
  ownReminder,
  PAYMENT_LEAD,
  paymentReminders,
  pitReminder,
  priceReminders,
  rateReminders,
  type ReminderKind,
  statementReminders,
} from './engine.js';
import { problem, says } from '../i18n/texts.js';

export const RemindersQuery = z.object({ day: day.optional() });
export const NewReminder = z.object({
  title: z.string().trim().min(1, says('reminders.giveText')).max(120, says('reminders.max120')),
  day: day,
  source: z
    .string()
    .regex(/^[a-z0-9:-]{1,60}$/)
    .optional(),
});
export type NewReminder = z.infer<typeof NewReminder>;
const Key = z.string().regex(/^[a-z]+(:[0-9a-z-]+){1,2}$/, says('reminders.noReminder'));
export const Close = z.object({ key: Key });
export const Kinds = z.object({ off: z.array(z.enum(KINDS)).max(KINDS.length) });

export interface OwnRow {
  id: number;
  title: string;
  day: string;
  source: string | null;
}

/**
 * Reminders of one person: written by them, or made from their data (IKE and IKZE, the tax return, payments,
 * old statements, connections with banks, envelopes above plan, loans, prices they wait for). They show on the dashboard and beside the menu; there is no mail and no push.
 */
@Injectable()
export class RemindersService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly layout: LayoutService,
    private readonly bills: BillsService,
    private readonly envelopes: EnvelopesService,
    private readonly savings: SavingsService,
    private readonly alerts: AlertsService,
    private readonly deposits: DepositsService,
  ) {}

  async list(m: Member, day = today()) {
    const [own, marks, off, layout, made] = await Promise.all([
      this.own(m),
      this.db.query<Mark>(
        `SELECT key, snoozed_until AS "snoozedUntil", closed FROM reminder_marks WHERE ${personal('user_id', '$1')}`,
        [m.id],
      ),
      this.off(m),
      this.layout.get(m),
      this.made(m, day),
    ]);
    const list = [...own.map(ownReminder), ...made];
    return {
      due: due(list, marks, day, off, (f) => layout.features[f].on).map((r) => ({
        key: r.key,
        kind: r.kind,
        text: r.text,
        title: r.title,
        note: r.note,
        date: r.date,
        amount: r.amount,
        day: r.from,
        link: r.link,
        action: r.action,
      })),
      own,
      off,
    };
  }

  async create(m: Member, r: NewReminder) {
    return this.db.first<OwnRow>(
      `INSERT INTO reminders (user_id, title, day, source) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, source) DO UPDATE SET title = EXCLUDED.title, day = EXCLUDED.day, done = false
       RETURNING id, title, day, source`,
      [m.id, r.title, r.day, r.source ?? null],
    );
  }

  async remove(m: Member, id: number) {
    const gone = await this.db.query(
      `DELETE FROM reminders WHERE id = $2 AND ${personal('user_id', '$1')} RETURNING id`,
      [m.id, id],
    );
    if (!gone.length) throw new NotFoundException(problem('reminders.noReminder'));
  }

  /** Ends a reminder: paid, done or handled. A written one is kept as done, so `reopen` can bring it back. */
  async close(m: Member, key: string) {
    const id = ownId(key);
    if (id !== null) return this.markOwn(m, id, true);
    await this.db.query(
      `INSERT INTO reminder_marks (user_id, key, closed) VALUES ($1, $2, true)
       ON CONFLICT (user_id, key) DO UPDATE SET closed = true`,
      [m.id, key],
    );
  }

  /** Undoes `close`. */
  async reopen(m: Member, key: string) {
    const id = ownId(key);
    if (id !== null) return this.markOwn(m, id, false);
    await this.db.query(
      `UPDATE reminder_marks SET closed = false WHERE ${personal('user_id', '$1')} AND key = $2`,
      [m.id, key],
    );
  }

  private async markOwn(m: Member, id: number, done: boolean) {
    const changed = await this.db.query(
      `UPDATE reminders SET done = $3 WHERE id = $2 AND ${personal('user_id', '$1')} RETURNING id`,
      [m.id, id, done],
    );
    if (!changed.length) throw new NotFoundException(problem('reminders.noReminder'));
  }

  async setOff(m: Member, off: ReminderKind[]) {
    await this.db.query(
      `INSERT INTO reminder_prefs (user_id, off) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET off = EXCLUDED.off`,
      [m.id, [...new Set(off)]],
    );
    return { off: await this.off(m) };
  }

  /** The person's connections with banks; one whose access was taken away is not theirs to mend. */
  private banks(m: Member) {
    return this.db.query<Parameters<typeof bankReminders>[0][number]>(
      `SELECT id, bank, (valid_until AT TIME ZONE 'UTC')::date AS "validUntil",
              CASE WHEN last_error IS DISTINCT FROM 'noAccess' THEN (failing_since AT TIME ZONE 'UTC')::date END AS "failingSince",
              last_error IS NOT DISTINCT FROM 'expired' AS expired, automatic
       FROM bank_connections WHERE ${personal('user_id', '$1')} ORDER BY id`,
      [m.id],
    );
  }

  private own(m: Member) {
    return this.db.query<OwnRow>(
      `SELECT id, title, day, source FROM reminders WHERE ${personal('user_id', '$1')} AND NOT done ORDER BY day, id`,
      [m.id],
    );
  }

  private async off(m: Member): Promise<ReminderKind[]> {
    const row = await this.db.one<{ off: ReminderKind[] }>(
      `SELECT off FROM reminder_prefs WHERE ${personal('user_id', '$1')}`,
      [m.id],
    );
    return row?.off ?? [];
  }

  /** Reminders made from the data the person sees, as the screens they lead to show it. */
  private async made(m: Member, day: string) {
    const scope = await this.access.scope(m);
    const [wrappers, statements, events, month, methods, fixed, alerts, deposits, banks] = await Promise.all([
      this.db.query<{ kind: 'ike' | 'ikze' }>(
        `SELECT DISTINCT wrapper AS kind FROM broker_accounts WHERE id = ANY($1::bigint[]) AND wrapper IN ('ike', 'ikze')`,
        [scope.own('broker')],
      ),
      this.db.query<{ id: number; name: string; lastDate: string }>(
        `SELECT a.id, a.name, max(t.date) AS "lastDate" FROM bank_accounts a
         JOIN ${seenTx('$2')} t ON t.account_id = a.id AND t.source = 'file'
         WHERE a.id = ANY($1::bigint[]) AND NOT a.cash
           AND NOT EXISTS (SELECT 1 FROM bank_connection_accounts l JOIN bank_connections c ON c.id = l.connection_id
                           WHERE l.bank_account_id = a.id AND c.automatic AND c.next_at IS NOT NULL)
         GROUP BY a.id, a.name`,
        [scope.ids('bank'), scope.member.id],
      ),
      // From yesterday, so the calendar includes today's payments.
      this.bills.coming(scope, addDays(day, -1)),
      this.envelopes.month(scope, day.slice(0, 7)),
      this.savings.methods(m.householdId),
      this.db.query<{ id: number; name: string; fixedUntil: string }>(
        `SELECT id, name, fixed_until AS "fixedUntil" FROM loans
         WHERE id = ANY($1::bigint[]) AND rate_type = 'periodic' AND fixed_until >= $2::date`,
        [scope.ids('loan'), day],
      ),
      this.alerts.fired(scope),
      this.deposits.ending(scope),
      mayImport(m) ? this.banks(m) : [],
    ]);
    const soon = events.filter((e) => e.date >= day && e.date <= addDays(day, PAYMENT_LEAD));
    return ofMethod(
      [
        ikeReminder(
          day,
          wrappers.map((w) => w.kind),
        ),
        pitReminder(day, (y) => rulesFor(y)?.deadline ?? `${y + 1}-04-30`),
        ...paymentReminders(soon, day),
        ...statementReminders(statements, day, OLD_STATEMENT_DAYS),
        ...bankReminders(banks, day),
        ...envelopeReminders(month.envelopes, day),
        ...rateReminders(fixed, day),
        ...priceReminders(alerts, day),
        ...depositReminders(deposits, day),
      ].filter((r) => r !== null),
      { budget: methods.budget, bills: paysBills(methods) },
    );
  }
}

const ownId = (key: string) => (/^own:\d+$/.test(key) ? Number(key.slice(4)) : null);

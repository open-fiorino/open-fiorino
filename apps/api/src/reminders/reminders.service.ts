import { Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { BillsService } from '../bills/bills.service.js';
import { Access, type Member, personal, seenTx } from '../common/access.js';
import { addDays, today } from '../common/dates.js';
import { day } from '../common/zod.js';
import { OLD_STATEMENT_DAYS } from '../dashboard/engine.js';
import { Db } from '../db/db.service.js';
import { EnvelopesService } from '../envelopes/envelopes.service.js';
import { AlertsService } from '../investments/alerts.service.js';
import { LayoutService } from '../layout/layout.service.js';
import { SavingsService } from '../savings/savings.service.js';
import { rulesFor } from '../tax/rules.js';
import {
  due,
  envelopeReminders,
  ikeReminder,
  KINDS,
  type Mark,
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
export const Snooze = z.object({ key: Key, day: day });
export const Close = z.object({ key: Key });
export const Seen = z.object({ keys: z.array(Key).min(1).max(100) });
export const Kinds = z.object({ off: z.array(z.enum(KINDS)).max(KINDS.length) });

export interface OwnRow {
  id: number;
  title: string;
  day: string;
  source: string | null;
}

/**
 * Reminders of one person: written by them, or made from their data (IKE and IKZE, the tax return, payments,
 * old statements, envelopes above plan, loans, prices they wait for). They show on the dashboard and beside the menu; there is no mail and no push.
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
  ) {}

  async list(m: Member, day = today()) {
    const [own, marks, off, layout, made] = await Promise.all([
      this.own(m),
      this.db.query<Mark>(
        `SELECT key, snoozed_until AS "snoozedUntil", closed, seen FROM reminder_marks WHERE ${personal('user_id', '$1')}`,
        [m.id],
      ),
      this.off(m),
      this.layout.get(m),
      this.made(m, day),
    ]);
    const list = [...own.map(ownReminder), ...made];
    const seen = new Set(marks.filter((x) => x.seen).map((x) => x.key));
    return {
      due: due(list, marks, day, off, (f) => layout.features[f].on).map((r) => ({
        key: r.key,
        kind: r.kind,
        text: r.text,
        day: r.from,
        link: r.link,
        action: r.action,
        seen: seen.has(r.key),
      })),
      own,
      off,
    };
  }

  async create(m: Member, r: NewReminder) {
    return this.db.first<OwnRow>(
      `INSERT INTO reminders (user_id, title, day, source) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, source) DO UPDATE SET title = EXCLUDED.title, day = EXCLUDED.day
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

  /** Puts a reminder off until the day after `day`. */
  async snooze(m: Member, key: string, day: string) {
    const next = addDays(day, 1);
    const id = ownId(key);
    if (id !== null) {
      const moved = await this.db.query(
        `UPDATE reminders SET day = $3 WHERE id = $2 AND ${personal('user_id', '$1')} RETURNING id`,
        [m.id, id, next],
      );
      if (!moved.length) throw new NotFoundException(problem('reminders.noReminder'));
      return { until: next };
    }
    await this.db.query(
      `INSERT INTO reminder_marks (user_id, key, snoozed_until) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, key) DO UPDATE SET snoozed_until = EXCLUDED.snoozed_until, seen = false`,
      [m.id, key, next],
    );
    return { until: next };
  }

  /** Opened from the menu: still due, but no longer counted there. */
  async seen(m: Member, keys: string[]) {
    await this.db.query(
      `INSERT INTO reminder_marks (user_id, key, seen) SELECT $1, k, true FROM unnest($2::text[]) k
       ON CONFLICT (user_id, key) DO UPDATE SET seen = true`,
      [m.id, [...new Set(keys)]],
    );
  }

  /** Closes a reminder for good; a written one is deleted. */
  async close(m: Member, key: string) {
    const id = ownId(key);
    if (id !== null) return this.remove(m, id);
    await this.db.query(
      `INSERT INTO reminder_marks (user_id, key, closed) VALUES ($1, $2, true)
       ON CONFLICT (user_id, key) DO UPDATE SET closed = true`,
      [m.id, key],
    );
  }

  async setOff(m: Member, off: ReminderKind[]) {
    await this.db.query(
      `INSERT INTO reminder_prefs (user_id, off) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET off = EXCLUDED.off`,
      [m.id, [...new Set(off)]],
    );
    return { off: await this.off(m) };
  }

  private own(m: Member) {
    return this.db.query<OwnRow>(
      `SELECT id, title, day, source FROM reminders WHERE ${personal('user_id', '$1')} ORDER BY day, id`,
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
    const [wrappers, statements, events, month, methods, fixed, alerts] = await Promise.all([
      this.db.query<{ kind: 'ike' | 'ikze' }>(
        `SELECT DISTINCT wrapper AS kind FROM broker_accounts WHERE id = ANY($1::bigint[]) AND wrapper IN ('ike', 'ikze')`,
        [scope.own('broker')],
      ),
      this.db.query<{ id: number; name: string; lastDate: string }>(
        `SELECT a.id, a.name, max(t.date) AS "lastDate" FROM bank_accounts a
         JOIN ${seenTx('$2')} t ON t.account_id = a.id AND t.source = 'file'
         WHERE a.id = ANY($1::bigint[]) AND NOT a.cash GROUP BY a.id, a.name`,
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
    ]);
    const soon = events.filter((e) => e.date >= day && e.date <= addDays(day, PAYMENT_LEAD));
    return [
      ikeReminder(
        day,
        wrappers.map((w) => w.kind),
      ),
      pitReminder(day, (y) => rulesFor(y)?.deadline ?? `${y + 1}-04-30`),
      ...paymentReminders(soon, day),
      ...statementReminders(statements, day, OLD_STATEMENT_DAYS),
      ...(methods.budget === 'envelopes' ? envelopeReminders(month.envelopes, day) : []),
      ...rateReminders(fixed, day),
      ...priceReminders(alerts, day),
    ].filter((r) => r !== null);
  }
}

const ownId = (key: string) => (/^own:\d+$/.test(key) ? Number(key.slice(4)) : null);

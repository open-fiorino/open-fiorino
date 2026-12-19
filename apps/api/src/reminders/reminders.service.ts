import { Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { BillsService } from '../bills/bills.service.js';
import { Access, type Member, personal, seenTx } from '../common/access.js';
import { OLD_STATEMENT_DAYS } from '../dashboard/engine.js';
import { Db } from '../db/db.service.js';
import { EnvelopesService } from '../envelopes/envelopes.service.js';
import { LayoutService } from '../layout/layout.service.js';
import { SavingsService } from '../savings/savings.service.js';
import { rulesFor } from '../tax/rules.js';
import {
  addDays,
  due,
  envelopeReminders,
  ikeReminder,
  KINDS,
  type Mark,
  ownReminder,
  PAYMENT_LEAD,
  paymentReminders,
  pitReminder,
  rateReminders,
  type ReminderKind,
  statementReminders,
} from './engine.js';

const isoDay = z.iso
  .date('Podaj dzień jako RRRR-MM-DD')
  .refine((d) => d >= '1990-01-01' && d <= '2100-12-31', 'Podaj dzień jako RRRR-MM-DD');

export const RemindersQuery = z.object({ day: isoDay.optional() });
export const NewReminder = z.object({
  title: z.string().trim().min(1, 'Napisz, o czym przypomnieć').max(120, 'Najwyżej 120 znaków'),
  day: isoDay,
  source: z
    .string()
    .regex(/^[a-z0-9:-]{1,60}$/)
    .optional(),
});
export type NewReminder = z.infer<typeof NewReminder>;
const Key = z.string().regex(/^[a-z]+(:[0-9a-z-]+){1,2}$/, 'Nie ma takiego przypomnienia.');
export const Snooze = z.object({ key: Key, day: isoDay });
export const Close = z.object({ key: Key });
export const Kinds = z.object({ off: z.array(z.enum(KINDS)).max(KINDS.length) });

const today = () => new Date().toISOString().slice(0, 10);

export interface OwnRow {
  id: number;
  title: string;
  day: string;
  source: string | null;
}

/**
 * Reminders of one person: written by them, or made from their data (IKE and IKZE, the tax return, payments,
 * old statements, envelopes above plan, loans). They show on the dashboard and beside the menu; there is no mail and no push.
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
        day: r.from,
        link: r.link,
        action: r.action,
      })),
      own,
      off,
    };
  }

  async create(m: Member, r: NewReminder) {
    const row = await this.db.one<OwnRow>(
      `INSERT INTO reminders (user_id, title, day, source) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, source) DO UPDATE SET title = EXCLUDED.title, day = EXCLUDED.day
       RETURNING id, title, day, source`,
      [m.id, r.title, r.day, r.source ?? null],
    );
    return row!;
  }

  async remove(m: Member, id: number) {
    const gone = await this.db.query(
      `DELETE FROM reminders WHERE id = $2 AND ${personal('user_id', '$1')} RETURNING id`,
      [m.id, id],
    );
    if (!gone.length) throw new NotFoundException('Nie ma takiego przypomnienia.');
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
      if (!moved.length) throw new NotFoundException('Nie ma takiego przypomnienia.');
      return { until: next };
    }
    await this.db.query(
      `INSERT INTO reminder_marks (user_id, key, snoozed_until) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, key) DO UPDATE SET snoozed_until = EXCLUDED.snoozed_until`,
      [m.id, key, next],
    );
    return { until: next };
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
    const [wrappers, statements, overview, month, methods, fixed] = await Promise.all([
      this.db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM broker_accounts WHERE id = ANY($1::bigint[]) AND wrapper IN ('ike', 'ikze')`,
        [scope.own('broker')],
      ),
      this.db.query<{ id: number; name: string; lastDate: string }>(
        `SELECT a.id, a.name, max(t.date) AS "lastDate" FROM bank_accounts a
         JOIN ${seenTx('$2')} t ON t.account_id = a.id AND t.source = 'file'
         WHERE a.id = ANY($1::bigint[]) AND NOT a.cash GROUP BY a.id, a.name`,
        [scope.ids('bank'), scope.member.id],
      ),
      // From yesterday, so the calendar includes today's payments.
      this.bills.overview(m, addDays(day, -1)),
      this.envelopes.month(scope, day.slice(0, 7)),
      this.savings.methods(m.householdId),
      this.db.query<{ id: number; name: string; fixedUntil: string }>(
        `SELECT id, name, fixed_until AS "fixedUntil" FROM loans
         WHERE id = ANY($1::bigint[]) AND rate_type = 'periodic' AND fixed_until >= $2::date`,
        [scope.ids('loan'), day],
      ),
    ]);
    const soon = overview.events.filter((e) => e.date >= day && e.date <= addDays(day, PAYMENT_LEAD));
    return [
      ikeReminder(day, wrappers[0]!.n > 0),
      pitReminder(day, (y) => rulesFor(y)?.deadline ?? `${y + 1}-04-30`),
      ...paymentReminders(soon, day),
      ...statementReminders(statements, day, OLD_STATEMENT_DAYS),
      ...(methods.budget === 'envelopes' ? envelopeReminders(month.envelopes, day) : []),
      ...rateReminders(fixed, day),
    ].filter((r) => r !== null);
  }
}

const ownId = (key: string) => (/^own:\d+$/.test(key) ? Number(key.slice(4)) : null);

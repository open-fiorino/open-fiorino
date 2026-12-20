import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Member, Role } from '../common/access.js';
import { today } from '../common/dates.js';
import { Db } from '../db/db.service.js';
import { LayoutService } from '../layout/layout.service.js';
import {
  type Badge,
  BADGE_IDS,
  type BadgeId,
  BADGES,
  FOR_CHILDREN,
  LIMITS,
  STREAK_IDS,
  type StreakId,
  STREAKS,
} from './catalogue.js';
import { Turns } from '../common/turns.js';
import { Deeds } from './deeds.js';
import { crestOf, type Earned, streakOf, total } from './engine.js';
import { BadgeFacts, type Person } from './facts.service.js';
import { monthOf } from './months.js';
import { debtBadges } from './rules-debts.js';
import type { Shareable } from './public.js';
import { homeBadges, personBadges } from './rules-home.js';
import { investingBadges } from './rules-investing.js';

export const BadgePrefs = z
  .object({
    off: z.boolean(),
    streaks: z.array(z.enum(STREAK_IDS)).max(STREAK_IDS.length),
  })
  .partial();
export type BadgePrefs = z.infer<typeof BadgePrefs>;

interface Award {
  badge: BadgeId;
  level: number;
  on: string;
  home: boolean;
  /** Counts for the person who asks. */
  mine: boolean;
  createdAt: Date;
}

/** Badges, streaks and the crest: works them out from the data of a home and keeps what was earned. */
@Injectable()
export class BadgesService {
  /** Homes being worked out now, so two requests share one run. */
  private readonly running = new Map<number, Promise<void>>();
  /** The first visit of a day works the badges out; many such at once wait here, so that screens go before them. */
  private readonly turns = new Turns(2);
  /** Homes whose prices were still on their way: they are asked about again, and the first news wait. */
  private readonly waiting = new Set<number>();

  constructor(
    private readonly db: Db,
    private readonly facts: BadgeFacts,
    private readonly deeds: Deeds,
    private readonly layout: LayoutService,
  ) {}

  /** Everything for the screen of one person; badges of other people are not here, not even their number. */
  async screen(m: Member) {
    const prefs = await this.prefs(m);
    if (prefs.off) return { off: true as const };
    await this.fresh(m.householdId);
    const [awards, layout, months] = await Promise.all([this.awards(m), this.layout.get(m), this.months(m)]);
    const day = today();
    const present = monthOf(day);
    const on = (b: { pillar?: Badge['pillar'] }) => !b.pillar || layout.features[b.pillar].on;
    const streaks = STREAK_IDS.filter((id) => on(STREAKS[id]) && m.role !== 'child').map((id) => {
      const s = STREAKS[id];
      const mine = months.filter((x) => x.streak === id);
      return {
        id,
        home: !!s.home,
        private: !!s.private,
        optional: !!s.optional,
        on: !s.optional || prefs.streaks.includes(id),
        ...streakOf(
          mine.map((x) => x.month),
          present,
        ),
      };
    });
    const badges = BADGE_IDS.filter((id) => visible(id, m.role, day) && on(BADGES[id])).flatMap((id) => {
      const b = BADGES[id];
      const got = awards.filter((a) => a.badge === id);
      if (b.secret && !got.length) return [];
      return [
        {
          id,
          section: b.section,
          home: !!b.home,
          private: !!b.private,
          points: b.points,
          levels: b.points.map((_, i) => got.find((a) => a.level === i + 1)?.on ?? null),
          /** Earned by the home before this person lived there: shown, without points for them. */
          before: got.length > 0 && !got.some((a) => a.mine),
        },
      ];
    });
    const points = this.points(awards, months, prefs.streaks);
    // Seeing the screen is hearing the news.
    await this.seen(m);
    return { off: false as const, points, crest: crestOf(points), streaks, badges };
  }

  /**
   * What the person could show others: open badges and streaks that count for them, in the pillars they use. Null when
   * they want no badges. It works nothing out, so people from outside cannot make the server busy.
   */
  async shareable(m: Member): Promise<Shareable | null> {
    const prefs = await this.prefs(m);
    if (prefs.off || m.role === 'child') return null;
    const [awards, layout, months] = await Promise.all([this.awards(m), this.layout.get(m), this.months(m)]);
    const day = today();
    const on = (b: { pillar?: Badge['pillar']; private?: true }) =>
      !b.private && (!b.pillar || layout.features[b.pillar].on);
    const badges = BADGE_IDS.filter((id) => visible(id, m.role, day) && on(BADGES[id])).flatMap((id) => {
      const levels = awards.filter((a) => a.badge === id && a.mine).map((a) => a.level);
      return levels.length ? [{ id, level: Math.max(...levels), home: !!BADGES[id].home }] : [];
    });
    const chosen = (id: StreakId) => !STREAKS[id].optional || prefs.streaks.includes(id);
    const streaks = STREAK_IDS.filter((id) => on(STREAKS[id]) && chosen(id)).flatMap((id) => {
      const done = months.filter((x) => x.streak === id && x.mine).length;
      return done ? [{ id, months: done, home: !!STREAKS[id].home }] : [];
    });
    return { level: crestOf(this.points(awards, months, prefs.streaks)).level, badges, streaks };
  }

  /** What was earned since the person last heard of it; `first`: they never did, so it is one summary. */
  async news(m: Member) {
    const prefs = await this.prefs(m);
    if (prefs.off) return { first: false, items: [] };
    await this.fresh(m.householdId);
    if (!prefs.seenAt && this.waiting.has(m.householdId)) return { first: true, items: [] };
    const day = today();
    const items = (await this.awards(m))
      .filter((a) => visible(a.badge, m.role, day) && (!prefs.seenAt || a.createdAt > prefs.seenAt))
      .map(({ badge, level, home }) => ({ id: badge, level, home }));
    // Someone who has nothing yet will hear of the first ones as they come.
    if (!prefs.seenAt && !items.length) await this.seen(m);
    return { first: !prefs.seenAt, items };
  }

  async seen(m: Member) {
    await this.db.query(
      `INSERT INTO badge_prefs (user_id, seen_at) VALUES ($1, now())
       ON CONFLICT (user_id) DO UPDATE SET seen_at = now()`,
      [m.id],
    );
  }

  async setPrefs(m: Member, p: BadgePrefs) {
    await this.db.query(
      `INSERT INTO badge_prefs (user_id, off, streaks) VALUES ($1, coalesce($2, false), coalesce($3, '{}'::text[]))
       ON CONFLICT (user_id) DO UPDATE SET off = coalesce($2, badge_prefs.off), streaks = coalesce($3, badge_prefs.streaks)`,
      [m.id, p.off ?? null, p.streaks ? [...new Set(p.streaks)] : null],
    );
    const { off, streaks } = await this.prefs(m);
    return { off, streaks };
  }

  async prefs(m: Pick<Member, 'id'>) {
    return (
      (await this.db.one<{ off: boolean; streaks: StreakId[]; seenAt: Date | null }>(
        'SELECT off, streaks, seen_at AS "seenAt" FROM badge_prefs WHERE user_id = $1',
        [m.id],
      )) ?? { off: false, streaks: [], seenAt: null }
    );
  }

  /** Works the badges out when something changed or a new day came since the last time. */
  async fresh(householdId: number): Promise<void> {
    const now = this.running.get(householdId);
    if (now) return now;
    const row = await this.db.one<{ due: boolean }>(
      `SELECT badges_at IS NULL OR badges_at::date < current_date OR badges_at < changed_at
              OR badges_at < (SELECT max(created_at) FROM imports WHERE household_id = h.id)
              OR badges_at < (SELECT max(i.created_at) FROM app_invites v JOIN users u ON u.id = v.created_by
                              JOIN imports i ON i.user_id = v.used_by WHERE u.household_id = h.id) AS due
       FROM households h WHERE id = $1`,
      [householdId],
    );
    // Someone else may have started it while the database answered.
    const started = this.running.get(householdId);
    if (started) return started;
    if (!row?.due) return;
    const run = this.turns
      .take(() => this.workOut(householdId))
      .finally(() => this.running.delete(householdId));
    this.running.set(householdId, run);
    return run;
  }

  /** Running it twice changes nothing: what is earned is kept once and never taken back. */
  private async workOut(householdId: number): Promise<void> {
    const started = await this.db.first<{ now: string }>('SELECT now()::text AS now');
    const people = await this.facts.people(householdId);
    this.waiting.delete(householdId);
    const scope = await this.facts.common(householdId, people);
    if (scope) {
      const kept = await this.db.query<{ month: string }>(
        `SELECT to_char(month, 'YYYY-MM') AS month FROM badge_months
         WHERE household_id = $1 AND user_id IS NULL AND streak = 'shelf'`,
        [householdId],
      );
      const { facts, loans, onTime, overpaid } = await this.facts.home(
        scope,
        people,
        new Map(),
        new Set(kept.map((k) => k.month)),
      );
      const saved: string[][] = [];
      for (const p of people) {
        const months = await this.person({ id: p.id, role: p.role, householdId }, facts.months);
        if (p.role !== 'child') saved.push(months);
      }
      const counts = await this.db.query<{ id: number; n: number }>(
        'SELECT user_id AS id, count(*) AS n FROM badge_awards WHERE household_id = $1 AND user_id IS NOT NULL GROUP BY 1',
        [householdId],
      );
      const badges = new Map(counts.map((c) => [c.id, c.n]));
      const members = people.filter((p) => p.role !== 'child').map((p) => p.id);
      await this.keep(householdId, null, members, [
        ...homeBadges({
          ...facts,
          people: facts.people.map((p) => ({ ...p, badges: badges.get(p.id) ?? 0 })),
        }),
        ...debtBadges(loans, facts.today),
      ]);
      const [first, ...others] = saved;
      await this.keepMonths(householdId, null, members, facts.today, {
        bridge: onTime,
        balloons: overpaid,
        shelf: facts.plans.filter((p) => p.kept).map((p) => p.month),
        stars: facts.fresh,
        lights: (first ?? []).filter((m) => others.every((o) => o.includes(m))),
      });
    }
    if (this.waiting.has(householdId)) return;
    await this.db.query('UPDATE households SET badges_at = $2::timestamptz WHERE id = $1', [
      householdId,
      started.now,
    ]);
  }

  /** Own badges and streaks of one person; answers the months in which they put something aside. */
  private async person(m: Member, spending: Parameters<BadgeFacts['investing']>[1]): Promise<string[]> {
    const { facts, saved } = await this.facts.person(m);
    const child = m.role === 'child';
    const investing = child ? null : await this.facts.investing(m, spending);
    if (investing?.waiting) this.waiting.add(m.householdId);
    else if (investing) await this.watchPlan(m, investing.offPlan);
    await this.keep(
      m.householdId,
      m.id,
      [m.id],
      [...personBadges(facts), ...(investing ? investingBadges(investing.facts) : [])],
    );
    if (child) return [];
    const trades = investing?.facts.trades ?? [];
    const sold = new Set(
      trades.filter((t) => t.type === 'sell' && !t.redemption).map((t) => monthOf(t.date)),
    );
    const held = [...new Set((investing?.facts.assets ?? []).flatMap((a) => a.months.map((x) => x.month)))];
    await this.keepMonths(m.householdId, m.id, [m.id], facts.today, {
      city: saved,
      orchard: trades.filter((t) => t.type === 'buy').map((t) => monthOf(t.date)),
      sun: held.filter((x) => !sold.has(x)),
    });
    return saved;
  }

  /** Remembers that a portfolio left its plan, so coming back to it can be told from never leaving. */
  private async watchPlan(m: Member, off: number | null): Promise<void> {
    if (off === null) return;
    if (off >= LIMITS.offPlan) return this.deeds.did(m, 'offPlan');
    if (off > LIMITS.backOnPlan) return;
    const [left] = await this.db.query('SELECT 1 FROM badge_deeds WHERE user_id = $1 AND deed = $2', [
      m.id,
      'offPlan',
    ]);
    if (left) await this.deeds.did(m, 'onPlan');
  }

  private async keep(householdId: number, userId: number | null, members: number[], earned: Earned[]) {
    const now = earned.filter((e) => e.on <= today() && !!BADGES[e.badge].home === (userId === null));
    if (!now.length) return;
    await this.db.query(
      `INSERT INTO badge_awards (household_id, user_id, badge, level, earned_on, members)
       SELECT $1, $2, b, l, d, $6 FROM unnest($3::text[], $4::int[], $5::date[]) x (b, l, d)
       ON CONFLICT DO NOTHING`,
      [householdId, userId, now.map((e) => e.badge), now.map((e) => e.level), now.map((e) => e.on), members],
    );
  }

  private async keepMonths(
    householdId: number,
    userId: number | null,
    members: number[],
    day: string,
    done: Partial<Record<StreakId, string[]>>,
  ) {
    const rows = Object.entries(done).flatMap(([streak, months]) =>
      [...new Set(months)].filter((m) => m < monthOf(day)).map((m) => [streak, `${m}-01`] as const),
    );
    if (!rows.length) return;
    await this.db.query(
      `INSERT INTO badge_months (household_id, user_id, streak, month, members)
       SELECT $1, $2, s, m, $5 FROM unnest($3::text[], $4::date[]) x (s, m) ON CONFLICT DO NOTHING`,
      [householdId, userId, rows.map((r) => r[0]), rows.map((r) => r[1]), members],
    );
  }

  /** Own badges and those of the home; a child does not hear of the private ones of the home. */
  async awards(m: Member): Promise<Award[]> {
    const rows = await this.db.query<Award>(
      `SELECT badge, level, earned_on AS on, user_id IS NULL AS home, $2 = ANY(members) AS mine, created_at AS "createdAt"
       FROM badge_awards WHERE household_id = $1 AND (user_id IS NULL OR user_id = $2) ORDER BY earned_on, id`,
      [m.householdId, m.id],
    );
    return rows.filter((r) => BADGES[r.badge] && !(r.home && BADGES[r.badge].private && m.role === 'child'));
  }

  private months(m: Member) {
    return this.db.query<{ streak: StreakId; month: string; mine: boolean }>(
      `SELECT streak, to_char(month, 'YYYY-MM') AS month, $2 = ANY(members) AS mine FROM badge_months
       WHERE household_id = $1 AND (user_id IS NULL OR user_id = $2)`,
      [m.householdId, m.id],
    );
  }

  private points(awards: Award[], months: { streak: StreakId; mine: boolean }[], chosen: StreakId[]): number {
    return total(
      awards.filter((a) => a.mine),
      months.filter((x) => x.mine && (!STREAKS[x.streak]?.optional || chosen.includes(x.streak))).length,
    );
  }
}

/** Whether a person of this role may see the badge in the catalogue on a day. */
export const visible = (id: BadgeId, role: Role, day: string): boolean => {
  const b = BADGES[id];
  if (b.from && day < b.from) return false;
  if (FOR_CHILDREN.includes(id)) return role === 'child';
  return role !== 'child' || (!!b.home && !b.private);
};
export type { Person };

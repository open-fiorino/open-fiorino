import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Member, Role } from '../common/access.js';
import { today } from '../common/dates.js';
import { day } from '../common/zod.js';
import { Db } from '../db/db.service.js';
import { LayoutService } from '../layout/layout.service.js';
import {
  FOR_CHILDREN,
  HOME_RULES,
  type MomentId,
  MOMENTS,
  type Pillar,
  RULE_IDS,
  type RuleId,
  STREAK_IDS,
  type StreakId,
  STREAKS,
} from './catalogue.js';
import { Turns } from '../common/turns.js';
import { crestLevel, type Earned, once, streakOf } from './engine.js';
import { BadgeFacts, type Person } from './facts.service.js';
import { debtMoments } from './moments-debts.js';
import { homeMoments, personMoments } from './moments-home.js';
import { type InvestingFacts, investingMoments } from './moments-investing.js';
import { monthOf } from './months.js';
import type { Shareable } from './public.js';
import { closest, investingRules, type RuleNow, safetyCushion } from './rules.js';

export const BadgePrefs = z.object({ off: z.boolean() }).partial().strict();
export type BadgePrefs = z.infer<typeof BadgePrefs>;
/** Signs on the screens: one for each rule and each streak. */
const SIGN_IDS = [...RULE_IDS, ...STREAK_IDS] as const;
export const HideSign = z.object({ sign: z.enum(SIGN_IDS) }).strict();
export type HideSign = z.infer<typeof HideSign>;
/** Without a sign: all of them come back. */
export const ShowSigns = z.object({ sign: z.enum(SIGN_IDS).optional() }).strict();
export type ShowSigns = z.infer<typeof ShowSigns>;
export const SignsQuery = z.object({ day: day.optional() }).strict();
/** The key under which the row of the closest rule is put off or closed, as a reminder is. */
export const closestKey = (id: RuleId) => `rule:${id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

interface Award {
  badge: string;
  level: number;
  on: string;
  home: boolean;
  /** Earned while the person who asks was there. */
  mine: boolean;
  createdAt: Date;
}

type News = { kind: 'rule'; id: RuleId } | { kind: 'moment'; id: MomentId };
type NewsItem = News & { level: number; home: boolean };
const isRule = (id: string): id is RuleId => (RULE_IDS as readonly string[]).includes(id);
const isMoment = (id: string): id is MomentId => Object.hasOwn(MOMENTS, id);
const noInvesting = (day: string): InvestingFacts => ({
  today: day,
  accounts: [],
  whole: true,
  waiting: false,
  gaps: false,
  days: [],
  trades: [],
  assets: [],
  dividend: null,
  deposits: [],
  limits: [],
  prices: {},
});

/** The crest of five rules, moments and streaks: works them out from the data of a home and keeps what was earned. */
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
    private readonly layout: LayoutService,
  ) {}

  /** Everything for the screen of one person; what other people earned for themselves is not here. */
  async screen(m: Member) {
    const prefs = await this.prefs(m);
    if (prefs.off) return { off: true as const };
    const { awards, on, rules } = await this.standing(m);
    const moments = awards
      .filter((a) => isMoment(a.badge) && visible(a.badge, m.role) && on(MOMENTS[a.badge].pillar))
      .map((a) => {
        const id = a.badge as MomentId;
        return { id, level: a.level, on: a.on, home: a.home, private: !!MOMENTS[id].private };
      })
      .sort((a, b) => b.on.localeCompare(a.on) || b.level - a.level);
    // Seeing the screen is hearing the news.
    await this.seen(m);
    return {
      off: false as const,
      level: rules ? crestLevel(rules.filter((r) => r.met).length) : null,
      rules,
      moments,
    };
  }

  /**
   * The signs of rules and streaks on the screens they are about, with those the person hid. A hidden rule that is
   * no longer met comes back, to say what is missing. `closest`: the rule of the last row of things to do, unless
   * it was put off or closed.
   */
  async signs(m: Member, date = today()) {
    const prefs = await this.prefs(m);
    if (prefs.off) return { off: true as const };
    const [{ rules, streaks }, rows] = await Promise.all([
      this.standing(m),
      this.db.query<{ sign: string }>('SELECT sign FROM badge_hidden WHERE user_id = $1', [m.id]),
    ]);
    const hidden = new Set(rows.map((r) => r.sign));
    const back = (rules ?? []).filter((r) => hidden.has(r.id) && r.now.known && !r.now.met).map((r) => r.id);
    if (back.length) {
      await this.db.query('DELETE FROM badge_hidden WHERE user_id = $1 AND sign = ANY($2::text[])', [
        m.id,
        back,
      ]);
      for (const id of back) hidden.delete(id);
    }
    const near = rules?.find((r) => r.closest);
    const key = near && closestKey(near.id);
    const putOff =
      key &&
      (await this.db.one<{ key: string }>(
        `SELECT key FROM reminder_marks WHERE user_id = $1 AND key = $2 AND (closed OR snoozed_until > $3::date)`,
        [m.id, key, date],
      ));
    return {
      off: false as const,
      rules: rules?.map((r) => ({ id: r.id, met: r.met, now: r.now, hidden: hidden.has(r.id) })) ?? null,
      streaks: streaks.map((s) => ({ ...s, hidden: hidden.has(s.id) })),
      closest: near && key && !putOff ? { id: near.id, key } : null,
    };
  }

  async hide(m: Member, { sign }: HideSign) {
    await this.db.query('INSERT INTO badge_hidden (user_id, sign) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
      m.id,
      sign,
    ]);
  }

  async show(m: Member, { sign }: ShowSigns) {
    await this.db.query('DELETE FROM badge_hidden WHERE user_id = $1 AND ($2::text IS NULL OR sign = $2)', [
      m.id,
      sign ?? null,
    ]);
  }

  /** The rules and streaks of the person as they stand; no rules for a child and a home without investing. */
  private async standing(m: Member) {
    await this.fresh(m.householdId);
    const [awards, layout, months, states] = await Promise.all([
      this.awards(m),
      this.layout.get(m),
      this.months(m),
      this.states(m),
    ]);
    const on = (pillar?: Pillar) => !pillar || layout.features[pillar].on;
    const present = monthOf(today());
    const shown = rulesShown(m.role, on('investing'));
    const streaks = STREAK_IDS.filter((id) => shown && on(STREAKS[id].pillar)).map((id) => ({
      id,
      home: !!STREAKS[id].home,
      private: !!STREAKS[id].private,
      ...streakOf(
        months.filter((x) => x.streak === id).map((x) => x.month),
        present,
      ),
    }));
    const rules = shown
      ? RULE_IDS.map((id) => ({
          id,
          met: awards.find((a) => a.badge === id)?.on ?? null,
          now: states.get(id) ?? ({ known: false } as RuleNow),
        }))
      : null;
    const near = rules && closest(rules);
    return { awards, on, rules: rules?.map((r) => ({ ...r, closest: r.id === near })) ?? null, streaks };
  }

  /**
   * What the person could show others: the level of the crest and open moments that count for them, in the pillars
   * they use. Null when they want none of it. It works nothing out, so people from outside cannot make the server busy.
   */
  async shareable(m: Member): Promise<Shareable | null> {
    const prefs = await this.prefs(m);
    if (prefs.off || m.role === 'child') return null;
    const [awards, layout] = await Promise.all([this.awards(m), this.layout.get(m)]);
    const on = (pillar?: Pillar) => !pillar || layout.features[pillar].on;
    const badges = new Map<MomentId, { id: MomentId; level: number; home: boolean }>();
    for (const a of awards) {
      if (!isMoment(a.badge) || !a.mine) continue;
      const moment = MOMENTS[a.badge];
      if (moment.private || !on(moment.pillar) || !visible(a.badge, m.role)) continue;
      const level = Math.max(a.level, badges.get(a.badge)?.level ?? 0);
      badges.set(a.badge, { id: a.badge, level, home: a.home });
    }
    const met = awards.filter((a) => isRule(a.badge)).length;
    return {
      level: rulesShown(m.role, on('investing')) ? crestLevel(met) : null,
      badges: Object.keys(MOMENTS).flatMap((id) => badges.get(id as MomentId) ?? []),
    };
  }

  /** What came since the person last heard of it; `first`: they never did, so it is one quiet summary. */
  async news(m: Member) {
    const prefs = await this.prefs(m);
    if (prefs.off) return { first: false, level: null, items: [] };
    await this.fresh(m.householdId);
    if (!prefs.seenAt && this.waiting.has(m.householdId)) return { first: true, level: null, items: [] };
    const [awards, layout] = await Promise.all([this.awards(m), this.layout.get(m)]);
    const on = (pillar?: Pillar) => !pillar || layout.features[pillar].on;
    const rules = rulesShown(m.role, on('investing'));
    const fresh = (a: Award) => !prefs.seenAt || a.createdAt > prefs.seenAt;
    const items = awards.flatMap((a): NewsItem[] => {
      if (!fresh(a)) return [];
      if (isRule(a.badge)) return rules ? [{ kind: 'rule', id: a.badge, level: 1, home: a.home }] : [];
      if (isMoment(a.badge) && visible(a.badge, m.role) && on(MOMENTS[a.badge].pillar))
        return [{ kind: 'moment', id: a.badge, level: a.level, home: a.home }];
      return [];
    });
    // Someone who has nothing yet will hear of the first ones as they come.
    if (!prefs.seenAt && !items.length) await this.seen(m);
    const met = awards.filter((a) => isRule(a.badge)).length;
    return { first: !prefs.seenAt, level: rules ? crestLevel(met) : null, items };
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
      `INSERT INTO badge_prefs (user_id, off) VALUES ($1, coalesce($2, false))
       ON CONFLICT (user_id) DO UPDATE SET off = coalesce($2, badge_prefs.off)`,
      [m.id, p.off ?? null],
    );
    const { off } = await this.prefs(m);
    return { off };
  }

  async prefs(m: Pick<Member, 'id'>) {
    return (
      (await this.db.one<{ off: boolean; seenAt: Date | null }>(
        'SELECT off, seen_at AS "seenAt" FROM badge_prefs WHERE user_id = $1',
        [m.id],
      )) ?? { off: false, seenAt: null }
    );
  }

  /** Works the badges out when something changed or a new day came since the last time. */
  async fresh(householdId: number): Promise<void> {
    const now = this.running.get(householdId);
    if (now) return now;
    const row = await this.db.one<{ due: boolean }>(
      `SELECT badges_at IS NULL OR badges_at::date < current_date OR badges_at < changed_at
              OR badges_at < (SELECT max(created_at) FROM imports WHERE household_id = h.id) AS due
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
      // Months whose plan was kept are remembered, so that old ones are not worked out again.
      const kept = await this.db.query<{ month: string }>(
        `SELECT to_char(month, 'YYYY-MM') AS month FROM badge_months
         WHERE household_id = $1 AND user_id IS NULL AND streak = 'shelf'`,
        [householdId],
      );
      const { facts, loans, onTime } = await this.facts.home(
        scope,
        people,
        new Set(kept.map((k) => k.month)),
      );
      for (const p of people) await this.person({ id: p.id, role: p.role, householdId });
      const members = people.filter((p) => p.role !== 'child').map((p) => p.id);
      const cushion = safetyCushion(facts);
      await this.keep(householdId, null, members, [
        ...homeMoments(facts),
        ...debtMoments(loans, facts.today),
        ...once('safetyCushion', cushion.first),
      ]);
      await this.keepRules(householdId, null, { safetyCushion: cushion.now });
      await this.keepMonths(householdId, null, members, facts.today, {
        bridge: onTime,
        shelf: facts.plans.filter((p) => p.kept).map((p) => p.month),
      });
    }
    if (this.waiting.has(householdId)) return;
    await this.db.query('UPDATE households SET badges_at = $2::timestamptz WHERE id = $1', [
      householdId,
      started.now,
    ]);
  }

  /** Own rules, moments and streaks of one person. */
  private async person(m: Member): Promise<void> {
    const { facts, saved } = await this.facts.person(m);
    const child = m.role === 'child';
    const investing = child ? null : await this.facts.investing(m);
    if (investing?.waiting) this.waiting.add(m.householdId);
    const rules = child ? null : investingRules(investing ?? noInvesting(facts.today));
    await this.keep(
      m.householdId,
      m.id,
      [m.id],
      [
        ...personMoments(facts),
        ...(investing ? investingMoments(investing) : []),
        ...(rules ? Object.entries(rules).flatMap(([id, r]) => once(id as RuleId, r.first)) : []),
      ],
    );
    if (child || !rules) return;
    await this.keepRules(
      m.householdId,
      m.id,
      Object.fromEntries(Object.entries(rules).map(([id, r]) => [id, r.now])),
    );
    await this.keepMonths(m.householdId, m.id, [m.id], facts.today, {
      city: saved,
      orchard: (investing?.trades ?? []).filter((t) => t.type === 'buy').map((t) => monthOf(t.date)),
    });
  }

  private async keep(householdId: number, userId: number | null, members: number[], earned: Earned[]) {
    const ofHome = (id: Earned['badge']) =>
      isRule(id) ? HOME_RULES.includes(id) : !!MOMENTS[id as MomentId].home;
    const now = earned.filter((e) => e.on <= today() && ofHome(e.badge) === (userId === null));
    if (!now.length) return;
    await this.db.query(
      `INSERT INTO badge_awards (household_id, user_id, badge, level, earned_on, members)
       SELECT $1, $2, b, l, d, $6 FROM unnest($3::text[], $4::int[], $5::date[]) x (b, l, d)
       ON CONFLICT DO NOTHING`,
      [householdId, userId, now.map((e) => e.badge), now.map((e) => e.level), now.map((e) => e.on), members],
    );
  }

  private async keepRules(householdId: number, userId: number | null, now: Partial<Record<RuleId, RuleNow>>) {
    const rows = Object.entries(now);
    await this.db.query(
      `INSERT INTO badge_rules (household_id, user_id, rule, now)
       SELECT $1, $2, r, n FROM unnest($3::text[], $4::jsonb[]) x (r, n)
       ON CONFLICT (household_id, user_id, rule) DO UPDATE SET now = excluded.now`,
      [householdId, userId, rows.map(([r]) => r), rows.map(([, n]) => JSON.stringify(n))],
    );
  }

  private async keepMonths(
    householdId: number,
    userId: number | null,
    members: number[],
    day: string,
    done: Partial<Record<StreakId | 'shelf', string[]>>,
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

  /**
   * Own rules and moments and those of the home; a child does not hear of the private ones of the home. Awards of
   * badges that went stay in the table and are left out here.
   */
  async awards(m: Member): Promise<Award[]> {
    const rows = await this.db.query<Award>(
      `SELECT badge, level, earned_on AS on, user_id IS NULL AS home, $2 = ANY(members) AS mine, created_at AS "createdAt"
       FROM badge_awards WHERE household_id = $1 AND (user_id IS NULL OR user_id = $2) ORDER BY earned_on, id`,
      [m.householdId, m.id],
    );
    return rows.filter((r) => {
      if (isRule(r.badge)) return m.role !== 'child' && r.home === HOME_RULES.includes(r.badge);
      return isMoment(r.badge) && !(r.home && MOMENTS[r.badge].private && m.role === 'child');
    });
  }

  private async states(m: Member): Promise<Map<RuleId, RuleNow>> {
    const rows = await this.db.query<{ rule: RuleId; now: RuleNow; home: boolean }>(
      `SELECT rule, now, user_id IS NULL AS home FROM badge_rules
       WHERE household_id = $1 AND (user_id IS NULL OR user_id = $2)`,
      [m.householdId, m.id],
    );
    return new Map(rows.filter((r) => r.home === HOME_RULES.includes(r.rule)).map((r) => [r.rule, r.now]));
  }

  private months(m: Member) {
    return this.db.query<{ streak: StreakId; month: string }>(
      `SELECT streak, to_char(month, 'YYYY-MM') AS month FROM badge_months
       WHERE household_id = $1 AND (user_id IS NULL OR user_id = $2)`,
      [m.householdId, m.id],
    );
  }
}

/** The rules stand on the screen of an adult who invests; a child and a home without investing see moments only. */
export const rulesShown = (role: Role, investing: boolean): boolean => role !== 'child' && investing;

/** Whether a person of this role may see a moment. */
export const visible = (id: MomentId, role: Role): boolean => {
  const moment = MOMENTS[id];
  if (FOR_CHILDREN.includes(id)) return role === 'child';
  return role !== 'child' || (!!moment.home && !moment.private);
};
export type { Person };

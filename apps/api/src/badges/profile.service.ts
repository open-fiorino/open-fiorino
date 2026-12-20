import { randomBytes } from 'node:crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { AppInvites } from '../auth/app-invites.js';
import { Attempts } from '../auth/attempts.js';
import { NEW_ACCOUNTS, takeOr429 } from '../auth/auth.service.js';
import { sha } from '../auth/tokens.js';
import type { Member } from '../common/access.js';
import { Db } from '../db/db.service.js';
import { plural, problem, tr } from '../i18n/texts.js';
import { BadgesService } from './badges.service.js';
import { BADGE_IDS } from './catalogue.js';
import { type Choice, firstTop, MAX_TOP, type PublicProfile, publicProfile } from './public.js';

/** Days a link to a profile works. */
const LINK_DAYS = 365;
/** Public pages opened from one address in an hour. */
const OPENED = 12 * NEW_ACCOUNTS;

export const ProfilePatch = z
  .object({
    nickname: z.string().trim().max(40),
    crest: z.boolean(),
    badges: z.boolean(),
    homeBadges: z.boolean(),
    streaks: z.boolean(),
    top: z.array(z.enum(BADGE_IDS as [string, ...string[]])).max(MAX_TOP),
    /** The person answered, with their first invitation, what it shows. */
    asked: z.literal(true),
  })
  .partial();
export type ProfilePatch = z.infer<typeof ProfilePatch>;

interface Row extends Choice {
  nickname: string | null;
  asked: boolean;
  link: string | null;
  until: Date | null;
}
const NOTHING: Row = {
  nickname: null,
  crest: false,
  badges: false,
  homeBadges: false,
  streaks: false,
  top: [],
  asked: false,
  link: null,
  until: null,
};

/** What a link sent in a messenger looks like there. */
export interface Preview {
  title: string;
  description: string;
  /** File in `pictures/`. */
  image: string;
}

/** The public profile: what the person lets others see, on a page with a link and in their invitations. */
@Injectable()
export class ProfileService {
  private readonly opened = new Attempts(OPENED, 3_600_000);

  constructor(
    private readonly db: Db,
    private readonly badges: BadgesService,
    private readonly appInvites: AppInvites,
  ) {}

  /** For the person themselves: the switches, what there is to pick from, and exactly what others get. */
  async settings(m: Member) {
    await this.badges.fresh(m.householdId);
    const [row, all, name, { allowed }] = await Promise.all([
      this.row(m.id),
      this.badges.shareable(m),
      this.name(m.id),
      this.appInvites.list(m),
    ]);
    const { link, until, ...choice } = row;
    return {
      ...choice,
      nickname: row.nickname ?? '',
      off: !all,
      invites: allowed,
      has: { badges: all?.badges ?? [], streaks: !!all?.streaks.length },
      link: link && until && until > new Date() ? { link, until } : null,
      shown: publicProfile(row.nickname ?? name, row, all),
    };
  }

  async change(m: Member, p: ProfilePatch) {
    const row = await this.row(m.id);
    const next = { ...row, ...p, nickname: (p.nickname ?? row.nickname) || null };
    if (!p.top && !row.top.length && (p.badges || p.homeBadges))
      next.top = firstTop((await this.badges.shareable(m))?.badges ?? [], next);
    await this.db.query(
      `INSERT INTO public_profiles (user_id, nickname, crest, badges, home_badges, streaks, top, asked)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id) DO UPDATE SET nickname = $2, crest = $3, badges = $4, home_badges = $5, streaks = $6,
         top = $7, asked = $8`,
      [
        m.id,
        next.nickname,
        next.crest,
        next.badges,
        next.homeBadges,
        next.streaks,
        [...new Set(next.top)],
        next.asked,
      ],
    );
    return this.settings(m);
  }

  /** A new link; the one before stops working. */
  async makeLink(m: Member) {
    await this.db.query(
      `INSERT INTO public_profiles (user_id, link, link_until) VALUES ($1, $2, now() + $3 * interval '1 day')
       ON CONFLICT (user_id) DO UPDATE SET link = $2, link_until = excluded.link_until`,
      [m.id, randomBytes(24).toString('base64url'), LINK_DAYS],
    );
    return this.settings(m);
  }

  async removeLink(m: Member) {
    await this.db.query('UPDATE public_profiles SET link = NULL, link_until = NULL WHERE user_id = $1', [
      m.id,
    ]);
    return this.settings(m);
  }

  /** A link unknown, taken back or expired, and one of a person without access, answer the same. */
  async byLink(link: string, client: string): Promise<PublicProfile> {
    takeOr429(this.opened, client);
    const row = await this.db.one<{ id: number }>(
      'SELECT user_id AS id FROM public_profiles WHERE link = $1 AND link_until > now()',
      [link],
    );
    const shown = row && (await this.of(row.id));
    if (!shown) throw new NotFoundException(problem('badges.noProfile'));
    return shown;
  }

  /** The card of the person who sent an invitation, to a home or to the app. */
  async inviting(kind: 'home' | 'app', token: string, client: string): Promise<PublicProfile> {
    takeOr429(this.opened, client);
    const by = kind === 'app' ? await this.appInvites.from(token) : await this.homeInvite(token);
    const shown = by && (await this.of(by));
    if (!shown) throw new NotFoundException(problem('auth.inviteExpired'));
    return shown;
  }

  /** For the head of the page behind a link; undefined when the link does not work. */
  async preview(path: string, client: string): Promise<Preview | undefined> {
    const [, page, token] = /^\/(invite|join|p)\/([\w-]{1,200})\/?$/.exec(path) ?? [];
    if (!page || !token) return undefined;
    try {
      const p =
        page === 'p'
          ? await this.byLink(token, client)
          : await this.inviting(page === 'join' ? 'app' : 'home', token, client);
      const title = {
        p: tr('badges.previewProfile', { name: p.name }),
        join: tr('badges.previewApp', { name: p.name }),
        invite: tr('badges.previewHome', { name: p.name }),
      }[page]!;
      const about = [
        p.crest && tr('badges.previewLevel', { level: p.crest.level }),
        p.badges && plural(p.badges.count, 'badges.badgeCount'),
      ].filter(Boolean);
      return {
        title,
        description: about.join(', ') || tr('badges.previewNothing'),
        image: `link-${p.crest?.level ?? 0}.jpg`,
      };
    } catch {
      return undefined;
    }
  }

  private async homeInvite(token: string): Promise<number | undefined> {
    const row = await this.db.one<{ id: number | null }>(
      `SELECT created_by AS id FROM invites
       WHERE token_hash = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()`,
      [sha(token)],
    );
    return row?.id ?? undefined;
  }

  private async of(userId: number): Promise<PublicProfile | undefined> {
    const m = await this.db.one<Member & { name: string }>(
      `SELECT id, household_id AS "householdId", role, name FROM users
       WHERE id = $1 AND disabled_at IS NULL AND role <> 'child'`,
      [userId],
    );
    if (!m) return undefined;
    const [row, all] = await Promise.all([this.row(userId), this.badges.shareable(m)]);
    return publicProfile(row.nickname ?? m.name, row, all);
  }

  private async name(userId: number): Promise<string> {
    return (await this.db.first<{ name: string }>('SELECT name FROM users WHERE id = $1', [userId])).name;
  }

  private async row(userId: number): Promise<Row> {
    return (
      (await this.db.one<Row>(
        `SELECT nickname, crest, badges, home_badges AS "homeBadges", streaks, top, asked, link, link_until AS until
         FROM public_profiles WHERE user_id = $1`,
        [userId],
      )) ?? NOTHING
    );
  }
}

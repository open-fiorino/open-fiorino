import { Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { Attempts } from '../auth/attempts.js';
import { NEW_ACCOUNTS, takeOr429 } from '../auth/auth.service.js';
import { sha } from '../auth/tokens.js';
import type { Member } from '../common/access.js';
import { Db } from '../db/db.service.js';
import { plural, problem, tr } from '../i18n/texts.js';
import { BadgesService } from './badges.service.js';
import { MOMENT_IDS, type MomentId } from './catalogue.js';
import { type Choice, firstTop, MAX_TOP, type PublicProfile, publicProfile } from './public.js';

/** Invitation pages opened from one address in an hour. */
const OPENED = 12 * NEW_ACCOUNTS;

export const ProfilePatch = z
  .object({
    nickname: z.string().trim().max(40),
    crest: z.boolean(),
    badges: z.boolean(),
    homeBadges: z.boolean(),
    top: z.array(z.enum(MOMENT_IDS as [string, ...string[]])).max(MAX_TOP),
    /** The person answered, with their first invitation, what it shows. */
    asked: z.literal(true),
  })
  .partial();
export type ProfilePatch = z.infer<typeof ProfilePatch>;

interface Row extends Choice {
  nickname: string | null;
  asked: boolean;
}
const NOTHING: Row = {
  nickname: null,
  crest: false,
  badges: false,
  homeBadges: false,
  top: [],
  asked: false,
};

/** What a link sent in a messenger looks like there. */
export interface Preview {
  title: string;
  description: string;
  /** File in `pictures/`. */
  image: string;
}

/** What the person lets others see in their invitations to a home. */
@Injectable()
export class ProfileService {
  private readonly opened = new Attempts(OPENED, 3_600_000);

  constructor(
    private readonly db: Db,
    private readonly badges: BadgesService,
  ) {}

  /** For the person themselves: the switches, what there is to pick from, and exactly what others get. */
  async settings(m: Member) {
    await this.badges.fresh(m.householdId);
    const [row, all, name] = await Promise.all([this.row(m.id), this.badges.shareable(m), this.name(m.id)]);
    return {
      ...row,
      top: row.top.filter((id): id is MomentId => MOMENT_IDS.some((m) => m === id)),
      nickname: row.nickname ?? '',
      off: !all,
      has: all?.badges ?? [],
      shown: publicProfile(row.nickname ?? name, row, all),
    };
  }

  async change(m: Member, p: ProfilePatch) {
    const row = await this.row(m.id);
    const next = { ...row, ...p, nickname: (p.nickname ?? row.nickname) || null };
    if (!p.top && !row.top.length && (p.badges || p.homeBadges))
      next.top = firstTop((await this.badges.shareable(m))?.badges ?? [], next);
    await this.db.query(
      `INSERT INTO public_profiles (user_id, nickname, crest, badges, home_badges, top, asked)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id) DO UPDATE SET nickname = $2, crest = $3, badges = $4, home_badges = $5, top = $6,
         asked = $7`,
      [m.id, next.nickname, next.crest, next.badges, next.homeBadges, [...new Set(next.top)], next.asked],
    );
    return this.settings(m);
  }

  /** The card of the person who sent an invitation to a home. */
  async inviting(token: string, client: string): Promise<PublicProfile> {
    takeOr429(this.opened, client);
    const by = await this.homeInvite(token);
    const shown = by && (await this.of(by));
    if (!shown) throw new NotFoundException(problem('auth.inviteExpired'));
    return shown;
  }

  /** For the head of the page behind a link; undefined when the link does not work. */
  async preview(path: string, client: string): Promise<Preview | undefined> {
    const [, token] = /^\/invite\/([\w-]{1,200})\/?$/.exec(path) ?? [];
    if (!token) return undefined;
    try {
      const p = await this.inviting(token, client);
      const about = [
        p.crest && tr('badges.previewLevel', { level: p.crest.level }),
        p.badges && plural(p.badges.count, 'badges.momentCount'),
      ].filter(Boolean);
      return {
        title: tr('badges.previewHome', { name: p.name }),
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
        `SELECT nickname, crest, badges, home_badges AS "homeBadges", top, asked
         FROM public_profiles WHERE user_id = $1`,
        [userId],
      )) ?? NOTHING
    );
  }
}

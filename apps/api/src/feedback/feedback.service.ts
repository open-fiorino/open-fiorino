import { ForbiddenException, HttpException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { type Member, seesFeedback, serverAdmin } from '../common/access.js';
import { filter, Lists, type ListQuery, type ListSpec } from '../common/list.js';
import { Db } from '../db/db.service.js';
import { HOURLY_LIMIT, likePatterns, stems } from './engine.js';

export const KINDS = ['idea', 'bug', 'question'] as const;
export const STATUSES = ['new', 'planned', 'doing', 'done'] as const;

export const NewFeedback = z.object({
  kind: z.enum(KINDS),
  title: z.string().trim().min(5, 'Opisz to w kilku słowach').max(120),
  body: z.string().trim().max(2000).default(''),
  public: z.boolean(),
});
export type NewFeedback = z.infer<typeof NewFeedback>;

export const Answer = z
  .object({ status: z.enum(STATUSES), reply: z.string().trim().max(2000) })
  .partial()
  .refine((a) => a.status !== undefined || a.reply !== undefined, 'Podaj status albo odpowiedź');
export type Answer = z.infer<typeof Answer>;

export const SimilarQuery = z.object({ title: z.string().max(120).default('') });

/** The author never leaves the server: `mine` only tells the asking user it is theirs. */
const ITEM = `f.id, f.kind, f.title, f.body, f.public, f.status, f.reply, f.created_at AS "createdAt",
  v.n AS votes, EXISTS (SELECT 1 FROM feedback_votes m WHERE m.feedback_id = f.id AND m.user_id = $1) AS voted,
  f.user_id = $1 AS mine`;
const FROM = `feedback f
  CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM feedback_votes c WHERE c.feedback_id = f.id) v`;

export const FEEDBACK: ListSpec = {
  select: ITEM,
  from: FROM,
  // The scope binds the member first, as the `$1` that `select` and the `mine` filter use.
  scope: (s) => s.feedback('f'),
  key: 'f.id',
  sort: { votes: 'v.n', created: 'f.created_at' },
  defaultSort: '-votes',
  search: ['f.title', 'f.body'],
  filters: {
    public: filter.flag('f.public'),
    mine: filter.flag('f.user_id = $1'),
    kind: filter.oneOf('f.kind', KINDS),
    status: filter.oneOf('f.status', STATUSES),
  },
};

export interface Item {
  id: number;
  kind: string;
  title: string;
  body: string;
  public: boolean;
  status: string;
  reply: string;
  createdAt: string;
  votes: number;
  voted: boolean;
  mine: boolean;
}

@Injectable()
export class FeedbackService {
  constructor(
    private readonly db: Db,
    private readonly lists: Lists,
  ) {}

  list(member: Member, query: ListQuery) {
    return this.lists.page<Item>(FEEDBACK, member, query);
  }

  /** Tab counts and whether this user answers feedback. */
  async summary(userId: number) {
    return (await this.db.one<{ admin: boolean; public: number; mine: number; private: number }>(
      `SELECT ${serverAdmin('$1')} AS admin,
              count(*) FILTER (WHERE f.public)::int AS public,
              count(*) FILTER (WHERE f.user_id = $1)::int AS mine,
              count(*) FILTER (WHERE NOT f.public)::int AS private
       FROM feedback f WHERE ${seesFeedback('f', '$1')}`,
      [userId],
    ))!;
  }

  /** Public reports that share a word with the title being written. */
  similar(userId: number, title: string) {
    const words = stems(title);
    if (!words.length) return Promise.resolve([]);
    return this.db.query<Item>(
      `SELECT ${ITEM} FROM ${FROM}
       CROSS JOIN LATERAL (SELECT count(*) AS hits FROM unnest($2::text[]) p
                           WHERE f.title || ' ' || f.body ILIKE p) h
       WHERE f.public AND h.hits > 0
       ORDER BY h.hits DESC, v.n DESC, f.id DESC LIMIT 3`,
      [userId, likePatterns(words)],
    );
  }

  async create(userId: number, b: NewFeedback): Promise<Item> {
    const id = await this.db.tx(async (q) => {
      // One request at a time per user, so parallel ones cannot slip past the limit.
      await q.query('SELECT pg_advisory_xact_lock(4420, $1::int)', [userId]);
      const [{ n }] = await q.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM feedback WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
        [userId],
      );
      if (n >= HOURLY_LIMIT) {
        throw new HttpException(
          `Możesz wysłać najwyżej ${HOURLY_LIMIT} zgłoszeń na godzinę. Spróbuj ponownie później.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      const [row] = await q.query<{ id: number }>(
        `INSERT INTO feedback (user_id, kind, title, body, public) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [userId, b.kind, b.title, b.body, b.public],
      );
      return row.id;
    });
    return this.item(userId, id);
  }

  async vote(userId: number, id: number, on: boolean): Promise<Item> {
    const item = await this.item(userId, id);
    if (!item.public) throw new ForbiddenException('Na prywatne zgłoszenia się nie głosuje.');
    await this.db.query(
      on
        ? 'INSERT INTO feedback_votes (feedback_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING'
        : 'DELETE FROM feedback_votes WHERE feedback_id = $1 AND user_id = $2',
      [id, userId],
    );
    return this.item(userId, id);
  }

  async answer(userId: number, id: number, a: Answer): Promise<Item> {
    if (!(await this.summary(userId)).admin) {
      throw new ForbiddenException('Odpowiada tylko administrator, czyli pierwsze konto na tym serwerze.');
    }
    await this.item(userId, id);
    await this.db.query(
      'UPDATE feedback SET status = coalesce($2, status), reply = coalesce($3, reply) WHERE id = $1',
      [id, a.status ?? null, a.reply ?? null],
    );
    return this.item(userId, id);
  }

  private async item(userId: number, id: number): Promise<Item> {
    const row = await this.db.one<Item>(
      `SELECT ${ITEM} FROM ${FROM} WHERE f.id = $2 AND ${seesFeedback('f', '$1')}`,
      [userId, id],
    );
    if (!row) throw new NotFoundException('Nie ma takiego zgłoszenia.');
    return row;
  }
}

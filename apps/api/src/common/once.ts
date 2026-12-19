import {
  type CallHandler,
  ConflictException,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { firstValueFrom, from, type Observable } from 'rxjs';
import { Db } from '../db/db.service.js';
import { problem } from '../i18n/texts.js';

/**
 * A route that adds something: a request with the same `Idempotency-Key` from the same person adds it once and
 * gets the first answer again. Not for routes that answer with a secret, as answers are kept for a day.
 */
export const Once = () => SetMetadata('once', true);

const KEY = /^[\w-]{16,64}$/;

@Injectable()
export class OnceInterceptor implements NestInterceptor {
  constructor(
    private readonly db: Db,
    private readonly reflector: Reflector,
  ) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: { id: number } }>();
    const sent = req.headers['idempotency-key'];
    const once = this.reflector.get<boolean | undefined>('once', ctx.getHandler());
    if (!once || !req.user || typeof sent !== 'string' || !KEY.test(sent)) return next.handle();
    return from(this.serve(req.user.id, `${sent} ${req.path}`, next));
  }

  private async serve(userId: number, key: string, next: CallHandler): Promise<unknown> {
    await this.db.query(`DELETE FROM request_answers WHERE created_at < now() - interval '1 day'`);
    // One without an answer for a minute was cut off by a restart; the next request takes its place.
    const mine = await this.db.query(
      `INSERT INTO request_answers (user_id, key) VALUES ($1, $2)
       ON CONFLICT (user_id, key) DO UPDATE SET created_at = now()
         WHERE request_answers.answer IS NULL AND request_answers.created_at < now() - interval '1 minute'
       RETURNING 1`,
      [userId, key],
    );
    if (!mine.length) {
      const before = await this.db.one<{ answer: { body?: unknown } | null }>(
        'SELECT answer FROM request_answers WHERE user_id = $1 AND key = $2',
        [userId, key],
      );
      if (before?.answer) return before.answer.body;
      throw new ConflictException(problem('common.stillSaving'));
    }
    try {
      const body = await firstValueFrom(next.handle(), { defaultValue: undefined });
      await this.db.query('UPDATE request_answers SET answer = $3 WHERE user_id = $1 AND key = $2', [
        userId,
        key,
        JSON.stringify({ body }),
      ]);
      return body;
    } catch (e) {
      await this.db.query('DELETE FROM request_answers WHERE user_id = $1 AND key = $2', [userId, key]);
      throw e;
    }
  }
}

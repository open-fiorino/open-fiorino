import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import type { Request } from 'express';
import { mergeMap, type Observable } from 'rxjs';
import { Db } from '../db/db.service.js';

/** Notes that something of a home changed, so its badges are worked out anew when someone next asks for them. */
@Injectable()
export class ChangesInterceptor implements NestInterceptor {
  constructor(private readonly db: Db) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<Request & { user?: { householdId: number } }>();
    if (req.method === 'GET' || req.method === 'HEAD' || req.path.startsWith('/api/badges'))
      return next.handle();
    return next.handle().pipe(
      mergeMap(async (answer: unknown) => {
        if (req.user)
          await this.db.query('UPDATE households SET changed_at = now() WHERE id = $1', [
            req.user.householdId,
          ]);
        return answer;
      }),
    );
  }
}

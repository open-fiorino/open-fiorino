import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { refusal, type Role, rolesFor } from '../common/access.js';
import { AuthService, type User } from './auth.service.js';
import { type WayName, Ways } from './ways.js';
import { problem } from '../i18n/texts.js';

export const COOKIE = 'bilans_session';

export type AuthedRequest = Request & { user: User };

/** Route without any login. */
export const Public = () => SetMetadata('auth', 'public');
/** Route opened by an API token (Authorization: Bearer) instead of the session cookie. */
export const TokenAuth = () => SetMetadata('auth', 'token');

/**
 * Route of a sensitive action: the session must have proved a moment ago that it is the person. `sometimes`: only some
 * uses need it, so the service asks `AuthService.requireConfirmed` itself.
 */
export const Confirmed = (when: 'always' | 'sometimes' = 'always') => SetMetadata('confirmed', when);

/** Route of one way of signing in: refused when the server has that way switched off. */
export const SignInWay = (name: WayName) => SetMetadata('way', name);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().user,
);

export function sessionToken(req: Request): string | undefined {
  return req.headers.cookie
    ?.split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
}

/**
 * Browsers send Origin on writes; one from another site, or from another port of the same host, means a
 * forged request. Behind a proxy the address the browser used may come in `X-Forwarded-Host`.
 */
export function sameOrigin(req: Pick<Request, 'headers'>): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const from = new URL(origin);
    const hosts = [req.headers.host, req.headers['x-forwarded-host']].flatMap((h) => (h ? String(h) : []));
    return hosts.some((h) => new URL(`${from.protocol}//${h.split(',')[0].trim()}`).host === from.host);
  } catch {
    return false;
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
    private readonly ways: Ways,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const mode = this.reflector.getAllAndOverride<string>('auth', [ctx.getHandler(), ctx.getClass()]);
    if (!sameOrigin(req)) throw new ForbiddenException(problem('auth.foreignOrigin'));
    const way = this.reflector.get<string | undefined>('way', ctx.getHandler());
    if (way && !this.ways.on(way)) throw new ForbiddenException(problem('auth.wayOff'));
    if (mode === 'public') return true;

    let user: User | undefined;
    if (mode === 'token') {
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
      user = token ? await this.auth.userByApiToken(token) : undefined;
    } else {
      const token = sessionToken(req);
      user = token ? await this.auth.userBySession(token) : undefined;
    }
    if (!user) throw new UnauthorizedException(problem('auth.signInFirst'));
    const declared = this.reflector.getAllAndOverride<Role[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    if (!rolesFor(req.method, declared).includes(user.role)) {
      throw new ForbiddenException({ message: refusal(user.role) });
    }
    const confirmed = this.reflector.get<string | undefined>('confirmed', ctx.getHandler());
    // An MCP token has no session, so it can never pass here.
    if (confirmed === 'always') await this.auth.requireConfirmed(sessionToken(req));
    req.user = user;
    return true;
  }
}

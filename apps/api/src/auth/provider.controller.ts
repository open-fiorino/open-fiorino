import { Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { EVERYONE, Roles } from '../common/access.js';
import { ValidBody } from '../common/zod.js';
import { says } from '../i18n/texts.js';
import { Confirmed, CurrentUser, Public, SignInWay } from './auth.guard.js';
import { AuthService, type User } from './auth.service.js';
import { clientOf } from './client.js';
import { sessionToken, setStep, stepToken } from './cookies.js';
import { DOORS, Entrance } from './doors.js';
import { Provider, TRIP_MINUTES } from './provider.js';
import { sha } from './tokens.js';

/** Where the person was going; anything but an address of the app is left out. */
const Next = z.object({ next: z.string().max(500).optional() });
type Next = z.infer<typeof Next>;
const Start = z.object({ door: Entrance });
/** An invitation to a home has its own e-mail, so there the person gives only the name. */
const Accepted = DOORS.register.pick({ name: true, email: true }).partial({ email: true });
const Code = z.object({ code: z.string().trim().min(1, says('auth.giveCode')).max(20) });

@Controller('auth/oidc')
export class ProviderController {
  constructor(
    private readonly provider: Provider,
    private readonly auth: AuthService,
  ) {}

  @Get()
  @SignInWay('oidc')
  list(@CurrentUser() user: User) {
    return this.provider.list(user.id);
  }

  @Delete(':id')
  @SignInWay('oidc')
  @Confirmed()
  @Roles(...EVERYONE)
  @HttpCode(204)
  disconnect(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.provider.disconnect(user.id, id);
  }

  @Public()
  @Post('sign-in')
  @SignInWay('oidc')
  @HttpCode(200)
  async signIn(@Req() req: Request, @ValidBody(Next) b: Next, @Res({ passthrough: true }) res: Response) {
    return this.leave(await this.provider.start('sign-in', b.next, clientOf(req)), req, res);
  }

  @Post('connect')
  @SignInWay('oidc')
  @Confirmed()
  @Roles(...EVERYONE)
  @HttpCode(200)
  async connect(
    @CurrentUser() user: User,
    @Req() req: Request,
    @ValidBody(Next) b: Next,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.leave(await this.provider.start('connect', b.next, clientOf(req), who(user, req)), req, res);
  }

  @Post('confirm')
  @SignInWay('oidc')
  @Roles(...EVERYONE)
  @HttpCode(200)
  async confirm(
    @CurrentUser() user: User,
    @Req() req: Request,
    @ValidBody(Next) b: Next,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.leave(await this.provider.start('confirm', b.next, clientOf(req), who(user, req)), req, res);
  }

  /** A new account, an invitation or a one-time link: first the trip, then the form. */
  @Public()
  @Post('new/options')
  @SignInWay('oidc')
  @HttpCode(200)
  async startComingIn(
    @Req() req: Request,
    @ValidBody(Start) b: z.infer<typeof Start>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.leave(await this.provider.startComingIn(b.door, clientOf(req)), req, res);
  }

  @Public()
  @Get('new')
  @SignInWay('oidc')
  async newcomer(@Req() req: Request) {
    const { name, email, shown } = await this.provider.newcomer(stepToken(req));
    return { name, email, shown };
  }

  @Public()
  @Post('new')
  @SignInWay('oidc')
  async comeIn(
    @Req() req: Request,
    @ValidBody(Accepted) b: z.infer<typeof Accepted>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.auth.enter(await this.provider.comeIn(stepToken(req), b, clientOf(req)), req, res);
  }

  /** The provider sends the browser here; whatever happened, the person lands on a page of the app. */
  @Public()
  @Get('return')
  @SignInWay('oidc')
  async back(@Req() req: Request, @Res() res: Response) {
    const query = req.originalUrl.split('?')[1] ?? '';
    const landing = await this.provider.back(stepToken(req), query, clientOf(req));
    if ('user' in landing && landing.user) await this.auth.enter(landing.user, req, res);
    if ('step' in landing) setStep(req, res, landing.step, TRIP_MINUTES);
    res.redirect(303, landing.to);
  }

  @Public()
  @Post('code')
  @SignInWay('oidc')
  @HttpCode(200)
  async code(
    @Req() req: Request,
    @ValidBody(Code) b: z.infer<typeof Code>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { user, next } = await this.provider.withCode(stepToken(req), b.code);
    return { user: await this.auth.enter(user, req, res), next };
  }

  private leave(trip: { url: string; step: string }, req: Request, res: Response) {
    setStep(req, res, trip.step, TRIP_MINUTES, true);
    return { url: trip.url };
  }
}

const who = (user: User, req: Request) => ({ userId: user.id, session: sha(sessionToken(req) ?? '') });

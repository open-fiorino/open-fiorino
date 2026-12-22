import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from '@simplewebauthn/server';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { EVERYONE, Roles } from '../common/access.js';
import { ValidBody } from '../common/zod.js';
import { says } from '../i18n/texts.js';
import { Confirmed, CurrentUser, Public, SignInWay } from './auth.guard.js';
import { AuthService, type User } from './auth.service.js';
import { clientOf } from './client.js';
import { sessionToken, setStep, stepToken } from './cookies.js';
import { Door } from './doors.js';
import { CHALLENGE_MINUTES, Passkeys } from './passkeys.js';

/** What the browser made of the device's answer. The library reads it in full; here only that it has the shape. */
const Answer = z.object({
  answer: z.looseObject({
    id: z.string().min(1).max(2000),
    rawId: z.string().max(2000),
    type: z.literal('public-key'),
    response: z.record(z.string(), z.unknown()),
    clientExtensionResults: z.record(z.string(), z.unknown()),
  }),
});
type Answer = z.infer<typeof Answer>;
/** Somebody without a way in yet, and the way they came. */
const Start = z.object({ door: Door });
const ComeIn = Answer.extend({ door: Door });
const Name = z.object({ name: z.string().trim().min(1, says('auth.namePasskey')).max(60) });

@Controller('auth/passkeys')
export class PasskeysController {
  constructor(
    private readonly passkeys: Passkeys,
    private readonly auth: AuthService,
  ) {}

  @Get()
  @SignInWay('passkey')
  list(@CurrentUser() user: User) {
    return this.passkeys.list(user.id);
  }

  @Post('options')
  @SignInWay('passkey')
  @Confirmed()
  @Roles(...EVERYONE)
  @HttpCode(200)
  async startAdding(
    @CurrentUser() user: User,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.started(await this.passkeys.startAdding(user), req, res);
  }

  @Post()
  @SignInWay('passkey')
  @Confirmed()
  @Roles(...EVERYONE)
  add(@CurrentUser() user: User, @Req() req: Request, @ValidBody(Answer) b: Answer) {
    const answer = b.answer as unknown as RegistrationResponseJSON;
    return this.passkeys.add(user, stepToken(req), answer, req.headers['user-agent']);
  }

  @Patch(':id')
  @SignInWay('passkey')
  @Roles(...EVERYONE)
  @HttpCode(204)
  rename(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @ValidBody(Name) b: z.infer<typeof Name>,
  ) {
    return this.passkeys.rename(user.id, id, b.name);
  }

  @Delete(':id')
  @SignInWay('passkey')
  @Confirmed()
  @Roles(...EVERYONE)
  @HttpCode(204)
  remove(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.passkeys.remove(user.id, id);
  }

  @Public()
  @Post('new/options')
  @SignInWay('passkey')
  @HttpCode(200)
  async startComingIn(
    @Req() req: Request,
    @ValidBody(Start) b: z.infer<typeof Start>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.started(await this.passkeys.startComingIn(b.door, clientOf(req)), req, res);
  }

  @Public()
  @Post('new')
  @SignInWay('passkey')
  async comeIn(
    @Req() req: Request,
    @ValidBody(ComeIn) b: z.infer<typeof ComeIn>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const answer = b.answer as unknown as RegistrationResponseJSON;
    const agent = req.headers['user-agent'];
    const user = await this.passkeys.comeIn(b.door, stepToken(req), answer, clientOf(req), agent);
    return this.auth.enter(user, req, res);
  }

  @Public()
  @Post('sign-in/options')
  @SignInWay('passkey')
  @HttpCode(200)
  async startSigningIn(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.started(await this.passkeys.startSigningIn(clientOf(req)), req, res);
  }

  @Public()
  @Post('sign-in')
  @SignInWay('passkey')
  @HttpCode(200)
  async signIn(@Req() req: Request, @ValidBody(Answer) b: Answer, @Res({ passthrough: true }) res: Response) {
    const answer = b.answer as unknown as AuthenticationResponseJSON;
    return this.auth.enter(await this.passkeys.signIn(stepToken(req), answer, clientOf(req)), req, res);
  }

  @Post('confirm/options')
  @SignInWay('passkey')
  @Roles(...EVERYONE)
  @HttpCode(200)
  async startConfirming(
    @CurrentUser() user: User,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.started(await this.passkeys.startConfirming(user.id), req, res);
  }

  @Post('confirm')
  @SignInWay('passkey')
  @Roles(...EVERYONE)
  @HttpCode(204)
  confirm(@CurrentUser() user: User, @Req() req: Request, @ValidBody(Answer) b: Answer) {
    const answer = b.answer as unknown as AuthenticationResponseJSON;
    return this.passkeys.confirm(user.id, sessionToken(req) ?? '', stepToken(req), answer, clientOf(req));
  }

  /** The browser gets the question; what belongs to it stays here, under a value only this browser has. */
  private started<T>(s: { options: T; step: string }, req: Request, res: Response): T {
    setStep(req, res, s.step, CHALLENGE_MINUTES);
    return s.options;
  }
}

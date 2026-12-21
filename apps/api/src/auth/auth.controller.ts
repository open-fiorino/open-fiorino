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
import type { Request, Response } from 'express';
import { z } from 'zod';
import { EVERYONE, Roles } from '../common/access.js';
import { ValidBody } from '../common/zod.js';
import { Confirmed, COOKIE, CurrentUser, Public, sessionToken, SignInWay } from './auth.guard.js';
import { AuthService, SESSION_DAYS, TOKEN_SCOPES, type User } from './auth.service.js';
import { MIN_PASSWORD } from './password.js';
import { clientOf } from './client.js';
import { tr } from '../i18n/texts.js';

const Login = z.object({
  email: z.email(tr('auth.validEmail')).max(200),
  password: z.string().min(1, tr('auth.givePassword')).max(200),
});
const SignIn = Login.extend({ code: z.string().trim().max(20).optional() });
const Code = z.object({ code: z.string().trim().min(1, tr('auth.giveCode')).max(20) });
const Email = z.object({ email: z.email(tr('auth.validEmail')).max(200) });
const Register = Login.extend({
  password: z
    .string()
    .min(MIN_PASSWORD, tr('auth.passwordTooShort', { min: String(MIN_PASSWORD) }))
    .max(200),
  name: z.string().trim().min(1, tr('auth.giveFirstName')).max(60),
  /** From the link of an invitation to the app. */
  invite: z.string().min(1).max(200).optional(),
});
const Profile = z
  .object({
    name: z.string().trim().min(1, tr('auth.giveFirstName')).max(60),
    household: z.string().trim().min(1, tr('auth.giveHouseholdName')).max(60),
  })
  .partial();
/** Also ends the MCP tokens; only a person who has some is asked. */
const agents = z.boolean().default(true);
const NewPassword = z.object({
  password: z
    .string()
    .min(MIN_PASSWORD, tr('auth.newPasswordTooShort', { min: String(MIN_PASSWORD) }))
    .max(200),
  agents,
});
const Join = z.object({
  token: z.string().min(1).max(200),
  password: z
    .string()
    .min(MIN_PASSWORD, tr('auth.passwordTooShort', { min: String(MIN_PASSWORD) }))
    .max(200),
  name: z.string().trim().min(1, tr('auth.giveFirstName')).max(60),
});
const Access = z.object({
  token: z.string().min(1).max(200),
  password: Join.shape.password,
  code: z.string().trim().max(20).optional(),
});
const Confirm = z.object({ password: z.string().min(1, tr('auth.givePassword')).max(200) });
const Everywhere = z.object({ agents });
const Leave = z.object({ successor: z.number().int().positive().optional() });
const Token = z.object({
  name: z.string().trim().min(1, tr('auth.nameToken')).max(60),
  scope: z.enum(TOKEN_SCOPES).default('write'),
});

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Tells screens before signing in whether to offer a new account and which ways of signing in there are. */
  @Public()
  @Get('signup')
  signup() {
    return this.auth.signup();
  }

  @Public()
  @Post('register')
  @SignInWay('password')
  async register(
    @Req() req: Request,
    @ValidBody(Register) b: z.infer<typeof Register>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.start(
      await this.auth.register(b.email, b.password, b.name, clientOf(req), b.invite),
      req,
      res,
    );
  }

  /** What an invitation link offers; also with sign-up closed. */
  @Public()
  @Get('invite/:token')
  invitation(@Param('token') token: string, @Req() req: Request) {
    return this.auth.invitation(token, clientOf(req));
  }

  @Public()
  @Post('join')
  @SignInWay('password')
  async join(
    @Req() req: Request,
    @ValidBody(Join) b: z.infer<typeof Join>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.start(await this.auth.join(b.token, b.password, b.name, clientOf(req)), req, res);
  }

  /** What a one-time link from the administrator of the server is for; opening it does not use it. */
  @Public()
  @Get('access/:token')
  accessLink(@Param('token') token: string, @Req() req: Request) {
    return this.auth.accessLink(token, clientOf(req));
  }

  @Public()
  @Post('access')
  @SignInWay('password')
  @HttpCode(200)
  async useAccessLink(
    @Req() req: Request,
    @ValidBody(Access) b: z.infer<typeof Access>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.start(
      await this.auth.useAccessLink(b.token, b.password, clientOf(req), b.code || undefined),
      req,
      res,
    );
  }

  @Public()
  @Post('login')
  @SignInWay('password')
  @HttpCode(200)
  async login(
    @Req() req: Request,
    @ValidBody(SignIn) b: z.infer<typeof SignIn>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.auth.login(b.email, b.password, clientOf(req), b.code);
    return 'id' in result ? this.start(result, req, res) : result;
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = sessionToken(req);
    if (token) await this.auth.closeSession(token);
    res.clearCookie(COOKIE, { path: '/' });
  }

  @Get('me')
  me(@CurrentUser() user: User) {
    return user;
  }

  @Patch('me')
  @Roles(...EVERYONE)
  updateMe(@CurrentUser() user: User, @ValidBody(Profile) b: z.infer<typeof Profile>) {
    return this.auth.updateProfile(user, b);
  }

  /** Whether this session proved a moment ago that it is the person, and how it can. */
  @Get('confirm')
  confirmation(@CurrentUser() user: User, @Req() req: Request) {
    return this.auth.confirmation(user.id, sessionToken(req) ?? '');
  }

  @Post('confirm')
  @SignInWay('password')
  @Roles(...EVERYONE)
  @HttpCode(204)
  confirm(@CurrentUser() user: User, @Req() req: Request, @ValidBody(Confirm) b: z.infer<typeof Confirm>) {
    return this.auth.confirmWithPassword(user.id, sessionToken(req) ?? '', b.password);
  }

  @Post('password')
  @SignInWay('password')
  @Confirmed()
  @Roles(...EVERYONE)
  @HttpCode(204)
  changePassword(
    @CurrentUser() user: User,
    @Req() req: Request,
    @ValidBody(NewPassword) b: z.infer<typeof NewPassword>,
  ) {
    return this.auth.changePassword(user, b.password, sessionToken(req) ?? '', b.agents);
  }

  @Post('delete')
  @Confirmed()
  @Roles(...EVERYONE)
  @HttpCode(204)
  async deleteAccount(
    @CurrentUser() user: User,
    @ValidBody(Leave) b: z.infer<typeof Leave>,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.deleteAccount(user, b.successor);
    res.clearCookie(COOKIE, { path: '/' });
  }

  @Post('email')
  @Confirmed()
  @Roles(...EVERYONE)
  @HttpCode(200)
  changeEmail(@CurrentUser() user: User, @ValidBody(Email) b: z.infer<typeof Email>) {
    return this.auth.changeEmail(user.id, b.email);
  }

  /** The secret leaves the server only here, before a code confirms it. */
  @Post('two-factor/setup')
  @Confirmed()
  @Roles(...EVERYONE)
  @HttpCode(200)
  startTwoFactor(@CurrentUser() user: User) {
    return this.auth.startTwoFactor(user);
  }

  @Post('two-factor/enable')
  @Roles(...EVERYONE)
  @HttpCode(200)
  enableTwoFactor(@CurrentUser() user: User, @ValidBody(Code) b: z.infer<typeof Code>) {
    return this.auth.enableTwoFactor(user.id, b.code);
  }

  @Post('two-factor/disable')
  @Confirmed()
  @Roles(...EVERYONE)
  @HttpCode(204)
  disableTwoFactor(@CurrentUser() user: User, @ValidBody(Code) b: z.infer<typeof Code>) {
    return this.auth.disableTwoFactor(user.id, b.code);
  }

  @Get('sessions')
  sessions(@CurrentUser() user: User, @Req() req: Request) {
    return this.auth.listSessions(user.id, sessionToken(req) ?? '');
  }

  @Delete('sessions/:id')
  @Roles(...EVERYONE)
  @HttpCode(204)
  async closeSession(
    @CurrentUser() user: User,
    @Param('id', ParseIntPipe) id: number,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (await this.auth.closeSessionById(user.id, id, sessionToken(req) ?? '')) {
      res.clearCookie(COOKIE, { path: '/' });
    }
  }

  /** Every device, this one too. */
  @Post('sessions/logout-all')
  @Roles(...EVERYONE)
  @HttpCode(204)
  async logoutEverywhere(
    @CurrentUser() user: User,
    @ValidBody(Everywhere) b: z.infer<typeof Everywhere>,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.closeAllSessions(user.id, b.agents);
    res.clearCookie(COOKIE, { path: '/' });
  }

  @Get('tokens')
  tokens(@CurrentUser() user: User) {
    return this.auth.listTokens(user.id);
  }

  @Post('tokens')
  @Confirmed()
  @Roles(...EVERYONE)
  createToken(@CurrentUser() user: User, @ValidBody(Token) b: z.infer<typeof Token>) {
    return this.auth.createToken(user.id, b.name, b.scope);
  }

  @Delete('tokens/:id')
  @Roles(...EVERYONE)
  @HttpCode(204)
  deleteToken(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.auth.deleteToken(user.id, id);
  }

  private async start(user: User, req: Request, res: Response): Promise<User> {
    res.cookie(COOKIE, await this.auth.openSession(user.id, req.headers['user-agent']), {
      httpOnly: true,
      sameSite: 'strict',
      secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
      path: '/',
      maxAge: SESSION_DAYS * 86_400_000,
    });
    return user;
  }
}

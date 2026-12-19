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
import { COOKIE, CurrentUser, Public, sessionToken } from './auth.guard.js';
import { AuthService, SESSION_DAYS, type User } from './auth.service.js';

const Login = z.object({
  email: z.email('Podaj poprawny adres e-mail').max(200),
  password: z.string().min(1, 'Podaj hasło').max(200),
});
const Register = Login.extend({
  password: z.string().min(8, 'Hasło musi mieć co najmniej 8 znaków').max(200),
  name: z.string().trim().min(1, 'Podaj imię').max(60),
});
const Profile = z
  .object({
    name: z.string().trim().min(1, 'Podaj imię').max(60),
    household: z.string().trim().min(1, 'Podaj nazwę domu').max(60),
  })
  .partial();
const NewPassword = z.object({
  current: z.string().min(1, 'Podaj obecne hasło').max(200),
  password: z.string().min(8, 'Nowe hasło musi mieć co najmniej 8 znaków').max(200),
});
const Confirm = z.object({ password: z.string().min(1, 'Podaj hasło').max(200) });
const Token = z.object({ name: z.string().trim().min(1, 'Nazwij token').max(60) });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Tells the login view whether to offer a new account. */
  @Public()
  @Get('signup')
  signup() {
    return this.auth.signup();
  }

  @Public()
  @Post('register')
  async register(
    @Req() req: Request,
    @ValidBody(Register) b: z.infer<typeof Register>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.start(await this.auth.register(b.email, b.password, b.name), req, res);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Req() req: Request,
    @ValidBody(Login) b: z.infer<typeof Login>,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.start(await this.auth.login(b.email, b.password), req, res);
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

  @Post('password')
  @Roles(...EVERYONE)
  @HttpCode(204)
  changePassword(
    @CurrentUser() user: User,
    @Req() req: Request,
    @ValidBody(NewPassword) b: z.infer<typeof NewPassword>,
  ) {
    return this.auth.changePassword(user.id, b.current, b.password, sessionToken(req) ?? '');
  }

  @Post('delete')
  @Roles(...EVERYONE)
  @HttpCode(204)
  async deleteAccount(
    @CurrentUser() user: User,
    @ValidBody(Confirm) b: z.infer<typeof Confirm>,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.deleteAccount(user, b.password);
    res.clearCookie(COOKIE, { path: '/' });
  }

  @Get('tokens')
  tokens(@CurrentUser() user: User) {
    return this.auth.listTokens(user.id);
  }

  @Post('tokens')
  @Roles(...EVERYONE)
  createToken(@CurrentUser() user: User, @ValidBody(Token) b: z.infer<typeof Token>) {
    return this.auth.createToken(user.id, b.name);
  }

  @Delete('tokens/:id')
  @Roles(...EVERYONE)
  @HttpCode(204)
  deleteToken(@CurrentUser() user: User, @Param('id', ParseIntPipe) id: number) {
    return this.auth.deleteToken(user.id, id);
  }

  private async start(user: User, req: Request, res: Response): Promise<User> {
    res.cookie(COOKIE, await this.auth.openSession(user.id), {
      httpOnly: true,
      sameSite: 'strict',
      secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
      path: '/',
      maxAge: SESSION_DAYS * 86_400_000,
    });
    return user;
  }
}

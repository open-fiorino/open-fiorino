import type { CookieOptions, Request, Response } from 'express';

/** The cookie of a session; `openfiorino_step` lives only between two steps of signing in. */
export const COOKIE = 'openfiorino_session';
const STEP = 'openfiorino_step';

function read(req: Request, name: string): string | undefined {
  return req.headers.cookie
    ?.split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

const options = (req: Request, minutes: number): CookieOptions => ({
  httpOnly: true,
  sameSite: 'strict',
  secure: req.secure || req.headers['x-forwarded-proto'] === 'https',
  path: '/',
  maxAge: minutes * 60_000,
});

export const sessionToken = (req: Request) => read(req, COOKIE);
export const setSession = (req: Request, res: Response, token: string, days: number) =>
  void res.cookie(COOKIE, token, options(req, days * 24 * 60));
export const clearSession = (res: Response) => void res.clearCookie(COOKIE, { path: '/' });

export const stepToken = (req: Request) => read(req, STEP);
/** `outside`: the step goes on after a trip to another site, and a strict cookie does not come back from one. */
export const setStep = (req: Request, res: Response, token: string, minutes: number, outside = false) =>
  void res.cookie(STEP, token, { ...options(req, minutes), ...(outside && { sameSite: 'lax' as const }) });

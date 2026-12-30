import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { chosenWays, lockedOut } from './auth/ways.js';
import { clientOf, trustedProxies } from './auth/client.js';
import { ProfileService } from './badges/profile.service.js';
import { Db } from './db/db.service.js';
import { CannotStart } from './common/cannot-start.js';
import { keptOf } from './backups/copies.js';
import { migrateWithCopy, placeOrNone } from './backups/update.js';
import { holdWhileRunning } from './db/running.js';
import { logLine } from './common/log.js';
import { chosenSource } from './prices/choice.js';
import { publicUrl } from './common/public-url.js';
import { OUTSIDE, serveWeb } from './web.js';
import { isApiPath, UNPREFIXED } from './common/api-path.js';
import { chooseLanguage, inLanguage, SENT_AMOUNTS, SENT_LANGUAGE } from './i18n/texts.js';

const WEB = fileURLToPath(new URL('../../web/dist/web/browser/', import.meta.url));

/** What has to be right before anything starts. */
async function prepare(): Promise<string[]> {
  // A wrong address would make links that do not work.
  publicUrl();
  chosenWays();
  chosenSource();
  await holdWhileRunning({
    log: (line) => Logger.log(logLine`${line}`, 'Db'),
    warn: (line) => Logger.warn(logLine`${line}`, 'Db'),
  });
  const kept = keptOf(process.env['BACKUPS_KEPT']);
  const place = await placeOrNone((line) => Logger.warn(logLine`${line}`, 'Backups'));
  await place?.tidy();
  const applied = await migrateWithCopy(place, kept, {
    log: (line) => Logger.log(logLine`${line}`, 'Backups'),
    error: (line) => Logger.error(logLine`${line}`, 'Backups'),
  });
  const db = new Db();
  const locked = await lockedOut(db).finally(() => db.onApplicationShutdown());
  if (locked.length)
    Logger.warn(
      logLine`accounts nobody can sign in to, as SIGN_IN_CUT_OFF allows: ${locked.join(', ')}`,
      'Access',
    );
  return applied;
}

const applied = await prepare().catch((e: unknown) => {
  if (!(e instanceof CannotStart)) throw e;
  Logger.fatal(logLine`${e.message}`, 'OpenFiorino');
  process.exit(1);
});
if (applied.length) Logger.log(logLine`migrations applied: ${applied.join(', ')}`, 'Db');

const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.setGlobalPrefix('api', { exclude: [...UNPREFIXED] });
app.enableShutdownHooks();
app.disable('x-powered-by');
app.set('trust proxy', trustedProxies(process.env['TRUST_PROXY']));
app.useBodyParser('json', { limit: '1mb' });
// The guard settles the language once it knows who asks; until then it is the one the app sent.
app.use((req: Request, _: Response, next: NextFunction) =>
  inLanguage(chooseLanguage(null, req.headers[SENT_LANGUAGE]), next, req.headers[SENT_AMOUNTS] === 'marked'),
);
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  );
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  }
  // Financial data must not stay in the browser cache after signing out.
  if (isApiPath(req.path)) res.setHeader('Cache-Control', 'no-store');
  if (OUTSIDE.test(req.path)) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  next();
});
if (existsSync(WEB)) serveWeb(app, WEB, (req) => app.get(ProfileService).preview(req.path, clientOf(req)));

const port = Number(process.env['PORT'] ?? 4400);
await app.listen(port, process.env['HOST'] ?? '127.0.0.1');
Logger.log(logLine`http://localhost:${port}`, 'OpenFiorino');

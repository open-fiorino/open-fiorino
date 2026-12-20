import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { trustedProxies } from './auth/client.js';
import { migrate } from './db/migrate.js';
import { logLine } from './common/log.js';

const WEB = fileURLToPath(new URL('../../web/dist/web/browser/', import.meta.url));

const applied = await migrate();
if (applied.length) Logger.log(logLine`migrations applied: ${applied.join(', ')}`, 'Db');

const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.setGlobalPrefix('api');
app.enableShutdownHooks();
app.disable('x-powered-by');
app.set('trust proxy', trustedProxies(process.env['TRUST_PROXY']));
app.useBodyParser('json', { limit: '1mb' });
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
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  next();
});
if (existsSync(WEB)) {
  // File names of the bundle carry a hash of their content.
  app.useStaticAssets(WEB, {
    index: false,
    setHeaders: (res, path) => {
      if (/-[A-Za-z0-9_]{8}\.\w+$/.test(path))
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    // A file of an older bundle is gone: say so instead of answering with the page.
    if (/\.(js|css|map|woff2?|svg|png|ico)$/.test(req.path)) return void res.sendStatus(404);
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile('index.html', { root: WEB });
  });
}

const port = Number(process.env['PORT'] ?? 4400);
await app.listen(port, process.env['HOST'] ?? '127.0.0.1');
Logger.log(logLine`http://localhost:${port}`, 'Bilans');

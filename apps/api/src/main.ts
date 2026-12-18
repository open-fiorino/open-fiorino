import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { migrate } from './db/migrate.js';

const WEB = fileURLToPath(new URL('../../web/dist/web/browser/', import.meta.url));

const applied = await migrate();
if (applied.length) Logger.log(`migrations applied: ${applied.join(', ')}`, 'Db');

const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.setGlobalPrefix('api');
app.enableShutdownHooks();
app.disable('x-powered-by');
app.useBodyParser('json', { limit: '1mb' });
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});
if (existsSync(WEB)) {
  app.useStaticAssets(WEB, { index: false });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile('index.html', { root: WEB });
  });
}

const port = Number(process.env['PORT'] ?? 4400);
await app.listen(port, process.env['HOST'] ?? '127.0.0.1');
Logger.log(`http://localhost:${port}`, 'Bilans');

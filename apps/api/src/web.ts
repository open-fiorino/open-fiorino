import { readdirSync } from 'node:fs';
import { extname } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

/** The smallest first; the copies are made when the app is built (`scripts/compress-web.mjs`). */
const ENCODINGS = [
  ['br', '.br'],
  ['gzip', '.gz'],
] as const;

/** Which copy of a file a browser gets, by its `Accept-Encoding`; null for the plain one. */
export function encodingFor(file: string, accept: string, copies: ReadonlySet<string>) {
  const accepted = new Map(
    accept.split(',').map((part) => {
      const [name = '', ...params] = part.trim().toLowerCase().split(';');
      const q = params.map((p) => /^\s*q=([\d.]+)/.exec(p)?.[1]).find((x) => x !== undefined);
      return [name.trim(), q === undefined ? 1 : Number(q)];
    }),
  );
  return ENCODINGS.find(([name, ext]) => (accepted.get(name) ?? 0) > 0 && copies.has(file + ext)) ?? null;
}

/** The files of the web app; every other address that is not of the API opens the app itself. */
export function serveWeb(app: NestExpressApplication, root: string): void {
  const copies = new Set(
    readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.(br|gz)$/.test(f)),
  );
  /** Path of the copy to send, with its headers set. Answers of the API never come here: they stay plain. */
  const pick = (req: Request, res: Response, file: string): string => {
    const found = encodingFor(file, String(req.headers['accept-encoding'] ?? ''), copies);
    res.vary('Accept-Encoding');
    if (!found) return file;
    res.setHeader('Content-Encoding', found[0]);
    res.type(extname(file));
    return file + found[1];
  };

  app.use((req: Request, res: Response, next: NextFunction) => {
    const file = req.path.slice(1);
    if ((req.method === 'GET' || req.method === 'HEAD') && copies.has(`${file}.br`))
      req.url = `/${pick(req, res, file)}`;
    next();
  });
  // File names of the bundle carry a hash of their content.
  app.useStaticAssets(root, {
    index: false,
    setHeaders: (res, path) => {
      if (/-[A-Za-z0-9_]{8}\.\w+(\.(br|gz))?$/.test(path))
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  });
  app.use((req: Request, res: Response, next: NextFunction) => {
    // A file of an older bundle is gone: say so instead of answering with the page.
    if (/\.(js|css|map|woff2?|svg|png|ico)$/.test(req.path)) return void res.sendStatus(404);
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(pick(req, res, 'index.html'), { root });
  });
}

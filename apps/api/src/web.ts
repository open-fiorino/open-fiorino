import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { isApiPath } from './common/api-path.js';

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

/** A page people outside may open; robots are told to keep it out of search engines. */
export const OUTSIDE = /^\/(?:api\/public|api\/auth\/(?:invite|access)|invite|access)\//;

export interface LinkPreview {
  title: string;
  description: string;
  image: string;
}

const escaped = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The page with a title, one line and a picture for messengers, which read them without running the app. */
export function withPreview(html: string, p: LinkPreview, origin: string): string {
  const tags = {
    'og:type': 'website',
    'og:title': p.title,
    'og:description': p.description,
    'og:image': `${origin}/pictures/${p.image}`,
    'og:image:width': '1200',
    'og:image:height': '630',
  };
  const meta = Object.entries(tags).map(([k, v]) => `<meta property="${k}" content="${escaped(v)}" />`);
  meta.push('<meta name="twitter:card" content="summary_large_image" />');
  // A function, so that `$&` in a name is only text.
  return html.replace('</head>', () => `${meta.join('')}</head>`);
}

/** The address the browser used, also behind a proxy; empty when it does not look like one. */
export function originOf(req: Pick<Request, 'headers' | 'protocol'>): string {
  const first = (v: string | string[] | undefined) =>
    (Array.isArray(v) ? v[0] : v)?.split(',')[0]?.trim() ?? '';
  const host = first(req.headers['x-forwarded-host']) || first(req.headers.host);
  const scheme = first(req.headers['x-forwarded-proto']) || req.protocol;
  return /^[\w.-]+(:\d+)?$/.test(host) && /^https?$/.test(scheme) ? `${scheme}://${host}` : '';
}

/** The files of the web app; every other address that is not of the API opens the app itself. */
export function serveWeb(
  app: NestExpressApplication,
  root: string,
  previewOf: (req: Request) => Promise<LinkPreview | undefined>,
): void {
  const page = readFileSync(join(root, 'index.html'), 'utf8');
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
    if (/\.(js|css|map|woff2?|svg|png|jpg|webp|webmanifest|ico)$/.test(req.path))
      return void res.sendStatus(404);
    if (req.method !== 'GET' || isApiPath(req.path)) return next();
    if (!OUTSIDE.test(req.path)) return res.sendFile(pick(req, res, 'index.html'), { root });
    // The page of a link that does not work is the same as of one that never did.
    previewOf(req).then((p) => {
      res.setHeader('Cache-Control', 'no-store');
      res.type('html').send(p ? withPreview(page, p, originOf(req)) : page);
    }, next);
  });
}

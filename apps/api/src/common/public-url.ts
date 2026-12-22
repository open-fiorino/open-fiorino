import { CannotStart } from './cannot-start.js';

/**
 * The one address people open the app at, for links made on the server: `PUBLIC_URL`, only a scheme, a host and
 * a port. Anything else would make links that do not work, so the app does not start with it.
 */
export function publicUrl(env: Record<string, string | undefined> = process.env): string {
  const given = env['PUBLIC_URL']?.trim();
  if (!given) return `http://localhost:${env['PORT'] || 4400}`;
  const wrong = new CannotStart(
    `PUBLIC_URL is "${given}". Give only the scheme, the host and the port people open the app at, such as https://openfiorino.example.com or http://192.168.1.20:4400.`,
  );
  if (!/^https?:\/\//i.test(given) || !URL.canParse(given)) throw wrong;
  const url = new URL(given);
  if (url.pathname !== '/' || url.search || url.hash || url.username || url.password || /[?#]/.test(given))
    throw wrong;
  return url.origin;
}

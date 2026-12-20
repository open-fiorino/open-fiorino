import type { Request } from 'express';

/**
 * What `trust proxy` of Express takes: nothing by default, so a header anybody can send does not say who asks.
 * `TRUST_PROXY` is the number of proxies in front of the app, or their addresses separated by commas.
 */
export function trustedProxies(value: string | undefined): false | number | string[] {
  const v = value?.trim();
  if (!v || v === '0' || v === 'false') return false;
  if (/^\d+$/.test(v)) return Number(v);
  return v
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
}

/** The address limits are counted for. One home has a whole /64 of IPv6, so that part of it counts as one. */
export function clientOf(req: Pick<Request, 'ip'>): string {
  const ip = (req.ip ?? 'unknown').replace(/^::ffff:(?=\d+\.)/i, '');
  if (!ip.includes(':')) return ip;
  const [head = '', tail] = ip.split('%')[0]!.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const all =
    tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  return `${all
    .slice(0, 4)
    .map((x) => x.replace(/^0+(?=.)/, '').toLowerCase())
    .join(':')}::/64`;
}

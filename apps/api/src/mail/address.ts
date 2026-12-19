import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const INTERNAL = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  INTERNAL.addSubnet(net, bits, 'ipv4');
}
for (const [net, bits] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2002::', 16],
  ['fec0::', 10],
] as const) {
  INTERNAL.addSubnet(net, bits, 'ipv6');
}

/** The first 64 bits of an IPv6 address are zero: loopback, unspecified or an IPv4 inside (compat, SIIT). */
function zeroPrefix(ip: string): boolean {
  const s = ip.split('%')[0].replace(/\d+\.\d+\.\d+\.\d+$/, '0:0');
  const [head, tail] = s.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups =
    tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  return groups.slice(0, 4).every((g) => parseInt(g, 16) === 0);
}

/** Loopback, private, link-local and other addresses that lead into the server's own network. */
export function isInternal(ip: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return isInternal(mapped[1]);
  const family = isIP(ip);
  if (!family) return true;
  if (family === 6 && zeroPrefix(ip)) return true;
  return INTERNAL.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

/** `MAIL_ALLOW_INTERNAL`: comma-separated `host` or `host:port` (IPv6 in brackets) the administrator allows. */
export function parseAllowList(raw: string | undefined): { host: string; port: number | null }[] {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((s) => {
      const m = /^\[([^\]]+)\](?::(\d+))?$/.exec(s) ?? /^([^:]+)(?::(\d+))?$/.exec(s);
      return m ? { host: m[1], port: m[2] ? Number(m[2]) : null } : { host: s, port: null };
    });
}

export class BlockedAddressError extends Error {}

export type Resolver = (host: string) => Promise<string[]>;
const dnsResolver: Resolver = async (host) => (await lookup(host, { all: true })).map((a) => a.address);

/**
 * The address to connect to. Refused when any address of the host is internal, unless the host (as typed or
 * as resolved) is on the administrator's allow list. The caller connects to this address, not to the name,
 * so a second DNS answer cannot point elsewhere.
 */
export async function resolveTarget(
  host: string,
  port: number,
  allow: { host: string; port: number | null }[],
  resolve: Resolver = dnsResolver,
): Promise<{ address: string; internal: boolean }> {
  const name = host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  const addresses = isIP(name) ? [name] : await resolve(name);
  if (!addresses.length) throw new BlockedAddressError('Nie znam takiego serwera poczty. Sprawdź adres.');
  const internal = addresses.some(isInternal);
  const allowed = (a: string) =>
    allow.some((e) => (e.host === name || e.host === a) && (e.port ?? port) === port);
  if (internal && !addresses.every(allowed)) {
    throw new BlockedAddressError(
      'Ten adres prowadzi do sieci wewnętrznej serwera. Administrator może go dopuścić w ustawieniu MAIL_ALLOW_INTERNAL.',
    );
  }
  return { address: addresses[0], internal };
}

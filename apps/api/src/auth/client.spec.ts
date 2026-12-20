import { describe, expect, it } from 'vitest';
import { clientOf, trustedProxies } from './client.js';

describe('clientOf', () => {
  it('takes an IPv4 address whole and an IPv6 one by its network', () => {
    expect(clientOf({ ip: '192.0.2.7' })).toBe('192.0.2.7');
    expect(clientOf({ ip: '::ffff:192.0.2.7' })).toBe('192.0.2.7');
    expect(clientOf({ ip: '2001:db8:1:2:aaaa::1' })).toBe('2001:db8:1:2::/64');
    expect(clientOf({ ip: '2001:0DB8:1:2:bbbb:0:0:9' })).toBe('2001:db8:1:2::/64');
    expect(clientOf({ ip: '2001:db8::1' })).toBe('2001:db8:0:0::/64');
    expect(clientOf({ ip: '::1' })).toBe('0:0:0:0::/64');
    expect(clientOf({ ip: undefined })).toBe('unknown');
  });
});

describe('trustedProxies', () => {
  it('trusts nobody unless told whom', () => {
    for (const v of [undefined, '', ' ', '0', 'false']) expect(trustedProxies(v)).toBe(false);
    expect(trustedProxies('1')).toBe(1);
    expect(trustedProxies('loopback, 10.0.0.0/8')).toEqual(['loopback', '10.0.0.0/8']);
  });
});

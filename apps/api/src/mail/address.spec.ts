import { describe, expect, it } from 'vitest';
import { isInternal, parseAllowList, resolveTarget } from './address.js';

const dns = (map: Record<string, string[]>) => async (h: string) => map[h] ?? [];

describe('internal addresses', () => {
  it('knows the server network', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '::1',
      'fd00::1',
      '::ffff:10.0.0.1',
      '0.0.0.0',
      '64:ff9b:1::a00:1',
      '::127.0.0.1',
      '::ffff:0:7f00:1',
      '2002:7f00:1::1',
      '2001:0:a00:1::1',
    ]) {
      expect(isInternal(ip), ip).toBe(true);
    }
    for (const ip of ['93.184.216.34', '2001:db8::1'.replace('db8', '4860')])
      expect(isInternal(ip), ip).toBe(false);
  });

  it('refuses names that lead inside unless the administrator allows them', async () => {
    const resolve = dns({
      'imap.example.com': ['93.184.216.34'],
      'nas.local': ['192.168.1.5'],
      'mixed.example': ['93.184.216.34', '10.0.0.1'],
    });
    await expect(resolveTarget('imap.example.com', 993, [], resolve)).resolves.toEqual({
      address: '93.184.216.34',
      internal: false,
    });
    await expect(resolveTarget('nas.local', 993, [], resolve)).rejects.toThrow(/sieci wewnętrznej/);
    await expect(resolveTarget('mixed.example', 993, [], resolve)).rejects.toThrow(/sieci wewnętrznej/);
    await expect(resolveTarget('127.0.0.1', 143, [], resolve)).rejects.toThrow(/sieci wewnętrznej/);
    await expect(resolveTarget('[::1]', 143, [], resolve)).rejects.toThrow(/sieci wewnętrznej/);
    await expect(resolveTarget('nope.example', 993, [], resolve)).rejects.toThrow(/Nie znam/);

    const allow = parseAllowList('nas.local:993, 127.0.0.1');
    await expect(resolveTarget('nas.local', 993, allow, resolve)).resolves.toMatchObject({
      address: '192.168.1.5',
    });
    await expect(resolveTarget('nas.local', 22, allow, resolve)).rejects.toThrow(/sieci wewnętrznej/);
    await expect(resolveTarget('127.0.0.1', 1234, allow, resolve)).resolves.toMatchObject({ internal: true });
  });

  it('reads the allow list', () => {
    expect(parseAllowList(' NAS.local:993 , [fd00::5]:143,10.0.0.2 ')).toEqual([
      { host: 'nas.local', port: 993 },
      { host: 'fd00::5', port: 143 },
      { host: '10.0.0.2', port: null },
    ]);
    expect(parseAllowList(undefined)).toEqual([]);
    expect(parseAllowList('fd00::5, ,')).toEqual([{ host: 'fd00::5', port: null }]);
  });

  it('reads IPv6 written in full, with a zone or ending in ::', () => {
    expect(isInternal('0:0:0:0:0:0:0:1')).toBe(true);
    expect(isInternal('::')).toBe(true);
    expect(isInternal('fe80::1%eth0')).toBe(true);
    expect(isInternal('2001:4860:0:0:0:0:0:8888')).toBe(false);
    expect(isInternal('2001:4860::')).toBe(false);
  });

  it('treats anything that is not an IP address as internal', () => {
    for (const s of ['nas.local', '', '256.1.1.1', '::ffff:999.0.0.1']) expect(isInternal(s), s).toBe(true);
  });
});

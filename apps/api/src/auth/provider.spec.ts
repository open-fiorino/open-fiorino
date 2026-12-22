import { describe, expect, it } from 'vitest';
import { inside } from './provider.js';
import { providerLacks, providerSettings } from './provider-settings.js';

const FULL = {
  OIDC_ISSUER: 'https://auth.example.com/realms/home',
  OIDC_CLIENT_ID: 'openfiorino',
  OIDC_CLIENT_SECRET: 'x',
  OIDC_NAME: ' Domowe konto ',
};

describe('settings of the provider', () => {
  it('are all needed, and the first missing one is named', () => {
    expect(providerLacks(FULL)).toBeUndefined();
    for (const key of Object.keys(FULL))
      expect(providerLacks({ ...FULL, [key]: ' ' })).toMatch(`Set ${key}:`);
    expect(providerSettings(FULL).name).toBe('Domowe konto');
  });

  it('take an issuer with a path, under HTTPS or on the loopback address', () => {
    const issuer = (OIDC_ISSUER: string) => providerLacks({ ...FULL, OIDC_ISSUER });
    for (const fine of [
      'https://auth.example.com',
      'https://auth.example.com/application/o/openfiorino/',
      'http://localhost:8080/realms/home',
      'http://127.0.0.1:9000',
    ])
      expect(issuer(fine), fine).toBeUndefined();
    for (const wrong of [
      'auth.example.com',
      'http://auth.example.com',
      'https://a.example.com/?x=1',
      'ftp://localhost',
    ])
      expect(issuer(wrong), wrong).toContain('OIDC_ISSUER is');
  });
});

describe('the address after a trip', () => {
  it('stays inside the app', () => {
    expect(inside('/settings/account?open=ways#a')).toBe('/settings/account?open=ways#a');
    for (const out of [
      undefined,
      '',
      'https://example.com',
      '//example.com',
      '/\\example.com',
      '/\t/example.com',
      'x',
    ])
      expect(inside(out), String(out)).toBe('/');
  });
});

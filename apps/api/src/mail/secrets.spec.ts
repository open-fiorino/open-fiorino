import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { keyFromEnv, SecretBox } from './secrets.js';

const KEY = 'test-only-key-0123456789abcdef0123456789';

describe('SecretBox', () => {
  it('seals so that only the same key opens', () => {
    const box = new SecretBox(KEY);
    const sealed = box.seal('haslo-aplikacji');
    expect(sealed).not.toContain('haslo');
    expect(box.seal('haslo-aplikacji')).not.toBe(sealed);
    expect(box.open(sealed)).toBe('haslo-aplikacji');
    expect(() => new SecretBox(`${KEY}x`).open(sealed)).toThrow();
  });

  it('saves nothing without a key', () => {
    const box = new SecretBox(null);
    expect(box.enabled).toBe(false);
    expect(() => box.seal('x')).toThrow(ServiceUnavailableException);
    expect(() => box.open('v1:abc')).toThrow(/OPENFIORINO_SECRET_KEY/);
  });

  it('takes the key from the environment only when long enough', () => {
    expect(keyFromEnv({ OPENFIORINO_SECRET_KEY: KEY })).toBe(KEY);
    expect(keyFromEnv({ OPENFIORINO_SECRET_KEY: 'short' })).toBeNull();
    expect(keyFromEnv({})).toBeNull();
  });
});

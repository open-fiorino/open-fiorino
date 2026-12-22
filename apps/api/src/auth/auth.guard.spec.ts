import { describe, expect, it } from 'vitest';
import { sameOrigin } from './auth.guard.js';

const req = (origin: string | undefined, host: string, forwarded?: string) => ({
  headers: { origin, host, ...(forwarded && { 'x-forwarded-host': forwarded }) },
});

describe('same origin', () => {
  it('lets the app itself write', () => {
    expect(sameOrigin(req('http://nas.local:4400', 'nas.local:4400'))).toBe(true);
    expect(sameOrigin(req('https://openfiorino.example.com', 'openfiorino.example.com'))).toBe(true);
    expect(
      sameOrigin(req('https://openfiorino.example.com', '127.0.0.1:4400', 'openfiorino.example.com')),
    ).toBe(true);
    expect(sameOrigin(req(undefined, 'nas.local:4400'))).toBe(true);
  });

  it('refuses another site and another service on the same host', () => {
    expect(sameOrigin(req('https://evil.example', 'nas.local:4400'))).toBe(false);
    expect(sameOrigin(req('http://nas.local:8080', 'nas.local:4400'))).toBe(false);
    expect(sameOrigin(req('null', 'nas.local:4400'))).toBe(false);
  });
});

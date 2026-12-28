import { describe, expect, it } from 'vitest';
import { deviceName } from './device.js';
import {
  base32,
  codeAt,
  fromBase32,
  matchStep,
  newSecret,
  normalizeCode,
  otpauthUri,
  recoveryCodes,
  stepAt,
} from './totp.js';

// RFC 6238, appendix B: the SHA-1 key is the ASCII text "12345678901234567890".
const RFC_KEY = base32(Buffer.from('12345678901234567890'));

describe('base32', () => {
  it('encodes the RFC 4648 examples and reads them back', () => {
    expect(base32(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(fromBase32('MZXW6YTBOI').toString()).toBe('foobar');
    expect(fromBase32('mzxw 6ytb oi======').toString()).toBe('foobar');
  });

  it('makes a 32 character secret', () => {
    expect(newSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });
});

describe('codeAt', () => {
  it('matches the RFC 6238 test vectors', () => {
    expect(codeAt(RFC_KEY, stepAt(59_000), 8)).toBe('94287082');
    expect(codeAt(RFC_KEY, stepAt(1_111_111_109_000), 8)).toBe('07081804');
    expect(codeAt(RFC_KEY, stepAt(20_000_000_000_000), 8)).toBe('65353130');
    expect(codeAt(RFC_KEY, stepAt(59_000))).toBe('287082');
  });
});

describe('matchStep', () => {
  const now = 1_111_111_109_000;
  const step = stepAt(now);

  it('takes the current code and one step either side', () => {
    expect(matchStep(RFC_KEY, codeAt(RFC_KEY, step), now, null)).toBe(step);
    expect(matchStep(RFC_KEY, codeAt(RFC_KEY, step - 1), now, null)).toBe(step - 1);
    expect(matchStep(RFC_KEY, codeAt(RFC_KEY, step + 1), now, null)).toBe(step + 1);
    expect(matchStep(RFC_KEY, codeAt(RFC_KEY, step - 2), now, null)).toBeNull();
  });

  it('refuses a code whose step was used already', () => {
    expect(matchStep(RFC_KEY, codeAt(RFC_KEY, step), now, step)).toBeNull();
    expect(matchStep(RFC_KEY, codeAt(RFC_KEY, step - 1), now, step - 1)).toBeNull();
    expect(matchStep(RFC_KEY, codeAt(RFC_KEY, step), now, step - 1)).toBe(step);
  });

  it('refuses a used code also after the window moved on', () => {
    for (const used of [step - 1, step, step + 1])
      for (const later of [30_000, 60_000])
        expect(matchStep(RFC_KEY, codeAt(RFC_KEY, used), now + later, used)).toBeNull();
  });

  it('refuses anything that is not six digits', () => {
    expect(matchStep(RFC_KEY, '', now, null)).toBeNull();
    expect(matchStep(RFC_KEY, `${codeAt(RFC_KEY, step)}0`, now, null)).toBeNull();
  });
});

describe('otpauthUri', () => {
  it('names the issuer and the account', () => {
    expect(otpauthUri('ABC', 'ola@example.com')).toBe(
      'otpauth://totp/OpenFiorino%3Aola%40example.com?secret=ABC&issuer=OpenFiorino',
    );
  });
});

describe('recovery codes', () => {
  it('makes ten different codes that survive typing them loosely', () => {
    const codes = recoveryCodes();
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}$/);
    expect(normalizeCode(' K4M2-9xqp ')).toBe('k4m29xqp');
  });
});

describe('deviceName', () => {
  it('names the browser and the system', () => {
    expect(deviceName('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe(
      'Firefox, Linux',
    );
    expect(
      deviceName(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari, iPhone');
    expect(
      deviceName(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
      ),
    ).toBe('Edge, Windows');
    expect(
      deviceName(
        'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome, Android');
  });

  it('falls back when the header says nothing useful', () => {
    expect(deviceName(undefined)).toBe('Nieznane urządzenie');
    expect(deviceName('curl/8.0')).toBe('Nieznane urządzenie');
  });
});

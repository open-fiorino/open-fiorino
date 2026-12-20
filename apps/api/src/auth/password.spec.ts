import { randomBytes, scryptSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { checkPassword, guessable, hashPassword } from './password.js';

describe('password hashes', () => {
  it('carry their cost', async () => {
    const hash = await hashPassword('zielony rower');
    expect(hash).toMatch(/^16384:8:5:[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(await checkPassword('zielony rower', hash)).toEqual({ ok: true, old: false });
    expect(await checkPassword('zielony rowek', hash)).toEqual({ ok: false, old: false });
  });

  it('made before still check, and say they are old', async () => {
    const salt = randomBytes(16);
    const old = `${salt.toString('hex')}:${scryptSync('krótkie', salt, 64).toString('hex')}`;
    expect(await checkPassword('krótkie', old)).toEqual({ ok: true, old: true });
    expect(await checkPassword('inne', old)).toEqual({ ok: false, old: false });
  });
});

describe('guessable', () => {
  it('refuses what anybody would try first', () => {
    for (const p of [
      'password1234',
      'P@ssw0rd2026!',
      'Hasło123456!',
      'haslohaslo12',
      'qwertyuiop12',
      '1qaz2wsx3edc',
      'qwerty123456',
      '123456789012',
      '098765432109',
      'aaaaaaaaaaaa',
      'abcabcabcabc',
      'abcdefghijkl',
      '!!!Polska2026!!!',
      'KochamCie1234',
      'legia-warszawa-1916',
    ])
      expect(guessable(p), p).toBe(true);
  });

  it('refuses the name and address of the person', () => {
    const own = ['aleksandra.nowak@example.com', 'Aleksandra Nowak'];
    for (const p of ['aleksandranowak', 'Aleksandra.Nowak1', 'aleksandra.nowak@example.com'])
      expect(guessable(p, own), p).toBe(true);
  });

  it('lets a few words of their own through', () => {
    for (const p of [
      'correct-horse',
      'zielony-rower',
      'moja ulubiona zupa',
      'haslo do banku kota',
      'x9$Kd!vR2mQz',
      'polska jesień 2026',
    ])
      expect(guessable(p, ['ola@example.com', 'Ola']), p).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import type { Db, Queryable } from '../db/db.service.js';
import { chosenWays, isCutOff, lockedOut, type Way, Ways, waysOf } from './ways.js';

const KNOWN: Way[] = [
  { name: 'password', has: () => 'u.a' },
  { name: 'key', has: (env) => `u.b = '${env['HOST']}'` },
  { name: 'card', has: () => 'u.c', lacks: (env) => (env['READER'] ? undefined : 'Set READER.') },
];
const chosen = (list?: string, env = {}) =>
  chosenWays({ SIGN_IN_METHODS: list, ...env }, KNOWN).map((w) => w.name);
const people = (...has: string[][]) =>
  ({ query: async () => has.map((h, i) => ({ id: i + 1, has: h })) }) as unknown as Queryable;

describe('ways of signing in', () => {
  it('are read from the list, the password when there is none', () => {
    expect(chosen()).toEqual(['password']);
    expect(chosen(' key , password,key')).toEqual(['key', 'password']);
    expect(chosen('card', { READER: 'x' })).toEqual(['card']);
  });

  it('stop the start with a sentence when the list is wrong', () => {
    expect(() => chosen('')).toThrow(/^SIGN_IN_METHODS is empty.*password, key, card\.$/);
    expect(() => chosen(' , ')).toThrow(/is empty/);
    expect(() => chosen('password,Key')).toThrow(
      'SIGN_IN_METHODS has "Key". The app knows: password, key, card.',
    );
    expect(() => chosen('card')).toThrow('SIGN_IN_METHODS has "card". Set READER.');
  });

  it('of an account are asked for in one query', () => {
    expect(waysOf({ HOST: 'x' }, KNOWN)).toBe(
      `array_remove(ARRAY[CASE WHEN u.a THEN 'password' END, CASE WHEN u.b = 'x' THEN 'key' END, CASE WHEN u.c THEN 'card' END], NULL)`,
    );
  });

  it('cut off only an account whose every way is off', () => {
    expect(isCutOff([], ['key'])).toBe(false);
    expect(isCutOff(['password'], ['key'])).toBe(true);
    expect(isCutOff(['password', 'key'], ['key'])).toBe(false);
  });

  it('stop the start when somebody would be locked out, unless it is allowed', async () => {
    const env = { SIGN_IN_METHODS: 'key' };
    const some = people(['password'], [], ['password', 'key'], ['card']);
    await expect(lockedOut(some, env, KNOWN)).rejects.toThrow(
      /^With SIGN_IN_METHODS=key nobody could sign in to 2 of the accounts: 1, 4\. They have only: password, card\./,
    );
    expect(await lockedOut(some, { ...env, SIGN_IN_CUT_OFF: 'allow' }, KNOWN)).toEqual([1, 4]);
    expect(await lockedOut(people(['key'], []), env, KNOWN)).toEqual([]);
    const many = people(...Array.from({ length: 30 }, () => ['password']));
    await expect(lockedOut(many, env, KNOWN)).rejects.toThrow(/30 of the accounts: 1, .*, 20…\./);
  });

  it('keep the last one that is on', async () => {
    let left = ['password'];
    const db = {
      query: async (sql: string) => (sql.includes('AS has') ? [{ has: left }] : []),
      tx: (work: (q: unknown) => unknown) => work(db),
    } as unknown as Db;
    const ways = new Ways(db);
    expect(await ways.remove(1, async () => 'gone')).toBe('gone');
    left = [];
    await expect(ways.remove(1, async () => 'gone')).rejects.toThrow(/ostatni sposób/);
    // One that is switched off does not count.
    left = ['key'];
    await expect(ways.remove(1, async () => 'gone')).rejects.toThrow(/ostatni sposób/);
  });
});

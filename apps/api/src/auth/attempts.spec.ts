import { describe, expect, test } from 'vitest';
import { Attempts } from './attempts.js';

const clock = () => {
  let t = 1_000_000;
  return { now: () => t, pass: (ms: number) => (t += ms) };
};

describe('attempts', () => {
  test('the sixth guess in a row is refused before it is checked', () => {
    const a = new Attempts(5, 60_000);
    const results = Array.from({ length: 20 }, () => a.take('ola@example.com'));
    expect(results.filter(Boolean)).toHaveLength(5);
  });

  test('a success forgets the guesses before it', () => {
    const a = new Attempts(5, 60_000);
    for (let i = 0; i < 4; i++) a.take('k');
    a.succeeded('k');
    for (let i = 0; i < 5; i++) expect(a.take('k')).toBe(true);
    expect(a.take('k')).toBe(false);
  });

  test('a lock ends a minute after the last attempt', () => {
    const c = clock();
    const a = new Attempts(5, 60_000, 10_000, c.now);
    for (let i = 0; i < 5; i++) a.take('k');
    c.pass(59_000);
    expect(a.take('k')).toBe(false);
    c.pass(61_000);
    expect(a.take('k')).toBe(true);
  });

  test('guesses on many other keys do not lift a lock', () => {
    const a = new Attempts(5, 60_000, 100);
    for (let i = 0; i < 5; i++) a.take('victim');
    for (let i = 0; i < 1000; i++) a.take(`random-${i}@example.com`);
    expect(a.take('victim')).toBe(false);
  });

  test('an attempt taken back leaves the others of the key', () => {
    const a = new Attempts(3, 60_000);
    for (let i = 0; i < 10; i++) {
      expect(a.take('address')).toBe(true);
      a.undo('address');
    }
    a.take('address');
    a.take('address');
    a.take('address');
    expect(a.take('address')).toBe(false);
  });

  test('says how long a lock still takes', () => {
    const c = clock();
    const a = new Attempts(1, 3_600_000, 10_000, c.now);
    a.take('address');
    expect(a.take('address')).toBe(false);
    expect(a.minutes('address')).toBe(60);
    c.pass(59.5 * 60_000);
    expect(a.minutes('address')).toBe(1);
    c.pass(60_000);
    expect(a.take('address')).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { Turns } from './turns.js';

describe('Turns', () => {
  it('runs at most as many at once as it was told, in the order they came', async () => {
    const turns = new Turns(2);
    const started: number[] = [];
    let running = 0;
    let most = 0;
    const answers = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        turns.take(async () => {
          started.push(n);
          most = Math.max(most, ++running);
          await new Promise((ok) => setTimeout(ok, 1));
          running--;
          return n * 10;
        }),
      ),
    );
    expect(most).toBe(2);
    expect(started).toEqual([1, 2, 3, 4, 5]);
    expect(answers).toEqual([10, 20, 30, 40, 50]);
  });

  it('gives the turn on after a failure', async () => {
    const turns = new Turns(1);
    const failed = turns.take(() => Promise.reject(new Error('no')));
    const next = turns.take(async () => 'done');
    await expect(failed).rejects.toThrow('no');
    await expect(next).resolves.toBe('done');
  });
});

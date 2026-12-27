import { describe, expect, it } from 'vitest';
import { CannotStart } from '../common/cannot-start.js';
import { type Copy, copyOf, DAY, due, keptOf, nameOf, type Reason, surplus } from './copies.js';

const NOW = new Date('2026-12-27T03:00:12.345Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const copy = (at: Date, reason: Reason = 'daily'): Copy => copyOf(nameOf(at, reason, '0.1.0'))!;
const days = (n: number, reason: Reason = 'daily') =>
  Array.from({ length: n }, (_, i) => copy(ago((i + 1) * DAY), reason));

describe('the name of a copy', () => {
  it('holds the moment, the reason and the version, and sorts by time', () => {
    const name = nameOf(NOW, 'daily', '0.1.0');
    expect(name).toBe('openfiorino-2026-12-27T030012Z-daily-v0.1.0.dump');
    expect(copyOf(name)).toEqual({
      name,
      at: new Date('2026-12-27T03:00:12Z'),
      reason: 'daily',
      version: '0.1.0',
    });
    expect(nameOf(ago(DAY), 'update', '1.10.0') < name).toBe(true);
  });
  it.each([
    '.openfiorino-2026-12-27T030012Z-daily-v0.1.0.dump.part',
    'openfiorino-2026-12-27T030012Z-weekly-v0.1.0.dump',
    'openfiorino-2026-13-45T030012Z-daily-v0.1.0.dump',
    'openfiorino-2026-12-27T030012Z-daily-v0.1.0/../x.dump',
    'notes.txt',
  ])('is not taken from %s', (name) => expect(copyOf(name)).toBeNull());
});

describe('a daily copy', () => {
  it('is due without one, or when the newest is a day old', () => {
    expect(due([], NOW, 14)).toBe(true);
    expect(due([copy(ago(DAY - 1000))], NOW, 14)).toBe(false);
    expect(due([copy(ago(DAY))], NOW, 14)).toBe(true);
    expect(due([copy(ago(3 * DAY)), copy(ago(60_000))], NOW, 14)).toBe(false);
  });
  it('after a night with the server off is made at the start', () => {
    expect(due([copy(ago(DAY + 8 * 3_600_000))], NOW, 14)).toBe(true);
  });
  it('does not count a copy before an update', () => {
    expect(due([copy(ago(60_000), 'update')], NOW, 14)).toBe(true);
  });
  it('is due again when the clock went back by a day', () => {
    expect(due([copy(new Date(NOW.getTime() + 2 * DAY))], NOW, 14)).toBe(true);
  });
  it('is never due with 0 kept', () => {
    expect(due([], NOW, 0)).toBe(false);
    expect(due([copy(ago(30 * DAY))], NOW, 0)).toBe(false);
  });
});

describe('copies that go', () => {
  it('are daily ones over the number kept, the oldest first', () => {
    const all = days(16);
    expect(surplus(all, 14)).toEqual([all[14]!.name, all[15]!.name]);
    expect(surplus(all.slice(0, 14), 14)).toEqual([]);
  });
  it('keep the last good one, whatever the number', () => {
    const all = days(3);
    expect(surplus(all, 1)).toEqual([all[1]!.name, all[2]!.name]);
  });
  it('are copies before updates over 3, apart from the daily ones', () => {
    const daily = days(14);
    const updates = days(5, 'update');
    expect(surplus([...daily, ...updates], 14)).toEqual([updates[3]!.name, updates[4]!.name]);
  });
  it('are no daily ones when they are off', () => {
    expect(surplus(days(20), 0)).toEqual([]);
  });
});

describe('the number of daily copies', () => {
  it('is 14 by default, and any whole number', () => {
    expect(keptOf(undefined)).toBe(14);
    expect(keptOf(' ')).toBe(14);
    expect(keptOf('0')).toBe(0);
    expect(keptOf('30')).toBe(30);
  });
  it.each(['-1', 'many', '1.5', '99999'])('refuses %s with a sentence', (v) =>
    expect(() => keptOf(v)).toThrow(CannotStart),
  );
});

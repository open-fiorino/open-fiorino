import { CannotStart } from '../common/cannot-start.js';

/** Why a copy was made: the daily one, or the one before migrations change the database. */
export type Reason = 'daily' | 'update';

export interface Copy {
  name: string;
  at: Date;
  reason: Reason;
  /** Of the app that made it. */
  version: string;
}

export const DAY = 24 * 60 * 60 * 1000;
/** Copies before migrations do not count towards the daily ones; this many of them stay. */
export const UPDATES_KEPT = 3;
export const DAILY_KEPT = 14;

const NAME = /^openfiorino-(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})(\d{2})Z-(daily|update)-v([\w.+-]+)\.dump$/;

/** `openfiorino-2026-12-27T030012Z-daily-v0.1.0.dump`: sorted by name is sorted by time. */
export function nameOf(at: Date, reason: Reason, version: string): string {
  const stamp = at.toISOString().replace(/[:-]|\.\d+/g, '');
  return `openfiorino-${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6)}-${reason}-v${version}.dump`;
}

/** A copy by its name; null for any other file. */
export function copyOf(name: string): Copy | null {
  const m = NAME.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi, s, reason, version] = m as unknown as string[];
  const at = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
  if (Number.isNaN(at.getTime())) return null;
  return { name, at, reason: reason as Reason, version: version! };
}

const newestFirst = (a: Copy, b: Copy) => b.at.getTime() - a.at.getTime();

/** A daily copy is due when the newest is a day old, or from a clock that has since gone back by a day. */
export function due(copies: Copy[], now: Date, kept: number): boolean {
  if (kept <= 0) return false;
  const [newest] = copies.filter((c) => c.reason === 'daily').sort(newestFirst);
  return !newest || Math.abs(now.getTime() - newest.at.getTime()) >= DAY;
}

/** Names of copies to delete once a new one is complete: daily ones over `kept`, and earlier copies before updates. */
export function surplus(copies: Copy[], kept: number): string[] {
  const over = (reason: Reason, keep: number) =>
    copies
      .filter((c) => c.reason === reason)
      .sort(newestFirst)
      .slice(keep)
      .map((c) => c.name);
  // With 0 no daily copy is made, and none is taken away either.
  return [...(kept > 0 ? over('daily', kept) : []), ...over('update', UPDATES_KEPT)];
}

/** How many daily copies to keep, from `BACKUPS_KEPT`; 0 turns them off. */
export function keptOf(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return DAILY_KEPT;
  if (!/^\d{1,4}$/.test(value.trim()))
    throw new CannotStart(
      `BACKUPS_KEPT must be a whole number of daily copies to keep, 0 to make none; it is "${value}".`,
    );
  return Number(value);
}

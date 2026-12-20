/**
 * Guesses of a password or code per key. An attempt is counted before it is checked, so guesses sent in
 * parallel cannot all pass the limit; a success forgets the key. After `limit` attempts the key waits until
 * `ms` have passed since the last one.
 */
export class Attempts {
  private readonly keys = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly limit = 5,
    private readonly ms = 60_000,
    private readonly max = 10_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Counts one attempt; false when the key is locked and the attempt must not be checked. */
  take(key: string): boolean {
    const now = this.now();
    const seen = this.keys.get(key);
    const live = seen && seen.until > now ? seen : undefined;
    if (live && live.count >= this.limit) return false;
    if (!live && this.keys.size >= this.max) this.prune(now);
    this.keys.set(key, { count: (live?.count ?? 0) + 1, until: now + this.ms });
    return true;
  }

  succeeded(key: string): void {
    this.keys.delete(key);
  }

  /** Takes back one attempt that turned out to be fine; the others of the key stay. */
  undo(key: string): void {
    const seen = this.keys.get(key);
    if (seen && --seen.count <= 0) this.keys.delete(key);
  }

  /** Minutes until a locked key may try again, at least one. */
  minutes(key: string): number {
    return Math.max(1, Math.ceil(((this.keys.get(key)?.until ?? 0) - this.now()) / 60_000));
  }

  /** Makes room without ever forgetting a lock: expired keys go first, then keys that are not locked. */
  private prune(now: number): void {
    for (const [k, v] of this.keys) if (v.until <= now) this.keys.delete(k);
    if (this.keys.size < this.max) return;
    for (const [k, v] of this.keys) if (v.count < this.limit) this.keys.delete(k);
  }
}

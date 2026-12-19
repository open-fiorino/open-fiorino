/**
 * Keys of requests that add something. A request sent again with the same content, because its answer never came or
 * the step after it failed, carries the same key, so the server adds the thing once. A finished one gets a new key
 * next time: two equal purchases are two purchases.
 */
const open = new Map<string, string>();
const saved = new Set<string>();
let runs = 0;

const fresh = () =>
  // Not randomUUID: it is missing on a page opened without https, such as a home server.
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export const requestKeys = {
  of(request: string): string {
    const key = open.get(request) ?? fresh();
    open.set(request, key);
    return key;
  },
  /** The server answered; outside a form nothing follows, so the key is done. */
  answered(request: string): void {
    if (runs) saved.add(request);
    else open.delete(request);
  },
  /** A form starts sending. */
  begin(): void {
    if (!runs++) saved.clear();
  },
  /** The form is done, or failed after `true`: something was saved already. */
  end(done: boolean): boolean {
    const any = saved.size > 0;
    if (done) for (const r of saved) open.delete(r);
    if (!--runs) saved.clear();
    return any;
  },
};

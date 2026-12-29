import type { HttpInterceptorFn } from '@angular/common/http';
import { signal } from '@angular/core';

const KEY = 'openfiorino.amounts';

/** What stands in place of every amount while they are hidden, whatever its size. */
export const MARK = '•••';

/** Where the server puts a person's amount inside a sentence it makes, so the app can hide it. */
export const AMOUNT_START = '\uE000';
export const AMOUNT_END = '\uE001';
const MARKED = new RegExp(`${AMOUNT_START}([^${AMOUNT_END}]*)${AMOUNT_END}`, 'g');

function saved(): boolean {
  try {
    return localStorage.getItem(KEY) === 'hidden';
  } catch {
    return false;
  }
}

const state = signal(saved());

/** Whether amounts are hidden on this device; read before the first screen draws, so none flashes. */
export const amountsHidden = state.asReadonly();

export function hideAmounts(hide: boolean): void {
  state.set(hide);
  try {
    if (hide) localStorage.setItem(KEY, 'hidden');
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage the choice lasts until the page reloads.
  }
}

/** A sentence of the server as it shows now: its marked amounts become the mark while hidden. */
export const shownText = (text: string, hidden = amountsHidden()) =>
  text.replace(MARKED, (_, amount: string) => (hidden ? (/^[-−+]/.exec(amount)?.[0] ?? '') + MARK : amount));

/** Every sentence inside an answer of the server, as `shownText` gives it; an answer without marks stays the same object. */
export function shownAnswer<T>(answer: T, hidden = amountsHidden()): T {
  const walk = (x: unknown): unknown => {
    if (typeof x === 'string') return x.includes(AMOUNT_START) ? shownText(x, hidden) : x;
    if (Array.isArray(x)) return x.map(walk);
    if (x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype)
      return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)]));
    return x;
  };
  return marked(answer) ? (walk(answer) as T) : answer;
}

function marked(x: unknown): boolean {
  if (typeof x === 'string') return x.includes(AMOUNT_START);
  if (Array.isArray(x)) return x.some(marked);
  if (x && typeof x === 'object') return Object.values(x).some(marked);
  return false;
}

/** Asks the server to mark amounts in its sentences; programs without the app get plain sentences. */
export const amountsInterceptor: HttpInterceptorFn = (req, next) =>
  next(req.url.startsWith('/api/') ? req.clone({ setHeaders: { 'X-Amounts': 'marked' } }) : req);

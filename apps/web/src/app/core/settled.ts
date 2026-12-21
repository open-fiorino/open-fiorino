import type { HttpInterceptorFn } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { finalize } from 'rxjs';

/** An answer often makes the screen ask for more; this long without a question means there are none. */
const QUIET = 50;
/** After that long the screen shows what it has: one slow answer, for example about prices, holds nothing back. */
const LONGEST = 4000;

/** Whether the open screen has its first data. Until then one placeholder stands for all of it, so nothing moves. */
@Injectable({ providedIn: 'root' })
export class Settled {
  readonly ready = signal(false);
  private busy = 0;
  private quiet = 0;
  private late = 0;

  /** Another screen has opened. */
  begin() {
    this.ready.set(false);
    clearTimeout(this.late);
    this.late = window.setTimeout(() => this.ready.set(true), LONGEST);
    this.look();
  }
  asked() {
    this.busy++;
  }
  answered() {
    this.busy--;
    this.look();
  }

  private look() {
    clearTimeout(this.quiet);
    if (this.busy || this.ready()) return;
    this.quiet = window.setTimeout(() => {
      if (this.busy) return;
      clearTimeout(this.late);
      this.ready.set(true);
    }, QUIET);
  }
}

export const settledInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method !== 'GET') return next(req);
  const settled = inject(Settled);
  settled.asked();
  return next(req).pipe(finalize(() => settled.answered()));
};

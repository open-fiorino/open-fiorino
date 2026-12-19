import { HttpErrorResponse } from '@angular/common/http';
import type { WritableSignal } from '@angular/core';
import { FormState } from '../ui';
import { errorText } from './api';

/** State of a form that sends something: `if (await this.form.run(() => api.post(…))) …`. */
export class Submit extends FormState {
  /** Runs the work once at a time. False when it failed; the form then shows why. */
  async run(work: () => Promise<unknown>): Promise<boolean> {
    if (this.busy()) return false;
    this.reset();
    this.busy.set(true);
    try {
      await work();
      return true;
    } catch (e) {
      const fields = e instanceof HttpErrorResponse && e.status === 400 ? (e.error?.fields ?? {}) : {};
      this.fail(
        errorText(e),
        // `items.0.date` from a list of one is the field `date`.
        Object.fromEntries(Object.entries<string>(fields).map(([k, v]) => [k.replace(/^.*\./, ''), v])),
      );
      return false;
    } finally {
      this.busy.set(false);
    }
  }
}

/** The line under a card whose changes save at once. */
export interface Note {
  kind: 'success' | 'error';
  text: string;
}

/** Runs a change that saves at once and notes the outcome: `done` when it worked, the reason when not. */
export async function attempt(
  note: WritableSignal<Note | null>,
  work: () => Promise<unknown>,
  done?: string,
): Promise<boolean> {
  try {
    await work();
    if (done) note.set({ kind: 'success', text: done });
    return true;
  } catch (e) {
    note.set({ kind: 'error', text: errorText(e) });
    return false;
  }
}

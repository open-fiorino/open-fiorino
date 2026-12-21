import { HttpErrorResponse } from '@angular/common/http';
import type { WritableSignal } from '@angular/core';
import { FormState } from '../ui';
import { errorText, Told } from './api';
import { tr } from './i18n';
import { Cancelled } from './passkeys';
import { requestKeys } from './request-keys';

/** State of a form that sends something: `if (await this.form.run(() => api.post(…))) …`. */
export class Submit extends FormState {
  /** Runs the work once at a time. False when it failed; the form then shows why. */
  async run(work: () => Promise<unknown>): Promise<boolean> {
    if (this.busy()) return false;
    this.reset();
    this.busy.set(true);
    requestKeys.begin();
    try {
      await work();
      requestKeys.end(true);
      return true;
    } catch (e) {
      if (e instanceof Told) {
        requestKeys.end(false);
        if (e instanceof Cancelled) this.calm.set(e.message);
        else this.fail(e.message);
        return false;
      }
      const saved = requestKeys.end(false);
      const fields = e instanceof HttpErrorResponse && e.status === 400 ? (e.error?.fields ?? {}) : {};
      this.fail(
        saved && !(e instanceof HttpErrorResponse) ? tr('core.savedThenFailed') : errorText(e),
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

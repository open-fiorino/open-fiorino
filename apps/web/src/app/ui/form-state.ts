import { InjectionToken, type Signal, signal } from '@angular/core';

/** What a form knows about itself: whether it is being sent, what went wrong and what went well. */
export class FormState {
  readonly busy = signal(false);
  readonly message = signal('');
  readonly success = signal('');
  /** Nothing went wrong and nothing was done, as when the person changed their mind. */
  readonly calm = signal('');
  /** Field name -> error. Names are the `name` attributes of inputs and the field names of the API. */
  readonly fields = signal<Record<string, string>>({});

  reset() {
    this.message.set('');
    this.success.set('');
    this.calm.set('');
    this.fields.set({});
  }

  fail(message: string, fields: Record<string, string> = {}) {
    this.success.set('');
    this.message.set(message);
    this.fields.set(fields);
  }

  clear(name: string) {
    if (this.fields()[name]) {
      this.fields.update(({ [name]: _, ...rest }) => rest);
    }
  }
}

/** Lets `ui-field` read its error from the form around it. */
export const FORM_STATE = new InjectionToken<{ state: Signal<FormState> }>('FORM_STATE');

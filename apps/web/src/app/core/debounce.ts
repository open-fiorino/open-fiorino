import { effect, type WritableSignal } from '@angular/core';

/** Copies the trimmed text into `target` once typing pauses for `ms`. Call it in a constructor. */
export function debounce(source: () => string, target: Pick<WritableSignal<string>, 'set'>, ms = 250) {
  effect((done) => {
    const text = source().trim();
    const timer = setTimeout(() => target.set(text), ms);
    done(() => clearTimeout(timer));
  });
}

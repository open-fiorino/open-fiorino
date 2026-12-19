import { computed, inject, Injectable, signal } from '@angular/core';
import { get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import type { BillView, Overview } from './model';

/** What the screens of the section share: the overview, the message after a change and the open windows. */
@Injectable()
export class BillsStore {
  readonly canWrite = inject(Auth).canWrite;
  readonly overview = get<Overview>(() => ({ url: 'bills' }));
  readonly data = latest(this.overview);
  readonly empty = computed(() => {
    const d = this.data();
    return !!d && !d.bills.length && !d.proposals.length && !d.events.length;
  });
  readonly message = signal('');
  readonly adding = signal(false);
  readonly details = signal(false);
  readonly chosen = signal<BillView | null>(null);

  open(b: BillView) {
    this.chosen.set(b);
    this.details.set(true);
  }
  refresh(message: string) {
    this.message.set(message);
    this.overview.reload();
  }
}

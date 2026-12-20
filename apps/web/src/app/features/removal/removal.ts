import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injectable,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, errorText, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Form, Notice } from '../../ui';
import { type Counts, type RemovableKind, removalTexts } from './model';

export interface Thing {
  kind: RemovableKind;
  id: number;
  name: string;
}

const URLS: Record<RemovableKind, string> = {
  loan: 'loans',
  bank: 'bank/accounts',
  broker: 'investments/accounts',
};

/** What was removed last, so its list can offer to bring it back. */
@Injectable({ providedIn: 'root' })
export class LastRemoved {
  readonly thing = signal<Thing | null>(null);
}

/** Asks before a loan or an account is removed: what goes with it, what changes and what stays. */
@Component({
  selector: 'app-remove-dialog',
  imports: [TranslocoPipe, Actions, Button, Dialog, Form],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'removal.question' | transloco: { name: thing().name }" [(open)]="open">
      <form [uiForm]="form" (submitted)="remove()">
        <ul data-testid="removal">
          @for (t of texts(); track t) {
            <li>{{ t }}</li>
          }
        </ul>
        <p class="meta">{{ 'removal.canUndo' | transloco }}</p>
        <ui-actions>
          <button uiButton="danger" [busy]="form.busy()">{{ action() }}</button>
          <button uiButton="link" type="button" (click)="open.set(false)">
            {{ 'common.cancel' | transloco }}
          </button>
        </ui-actions>
      </form>
    </ui-dialog>
  `,
  styles: `
    ul {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin: 0 0 12px;
      padding-left: 20px;
    }
  `,
})
export class RemoveDialog {
  private readonly api = inject(Api);
  private readonly last = inject(LastRemoved);
  protected readonly form = new Submit();
  readonly thing = input.required<Thing>();
  readonly open = model(false);
  readonly removed = output();

  private readonly counts = get<Counts>(() =>
    this.open() ? { url: `${URLS[this.thing().kind]}/${this.thing().id}/removal` } : undefined,
  );
  protected readonly texts = computed(() =>
    removalTexts(this.thing().kind, this.counts.hasValue() ? this.counts.value() : undefined),
  );
  protected readonly action = computed(() =>
    this.thing().kind === 'loan' ? tr('loans.removeLoan') : tr('removal.removeAccount'),
  );

  protected async remove() {
    const thing = this.thing();
    if (!(await this.form.run(() => this.api.delete(`${URLS[thing.kind]}/${thing.id}`)))) return;
    this.last.thing.set(thing);
    this.open.set(false);
    this.removed.emit();
  }
}

/** Says what was removed from this list and brings it back. */
@Component({
  selector: 'app-removed-notice',
  host: { style: 'display: contents' },
  imports: [TranslocoPipe, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown(); as t) {
      <ui-notice kind="success" [action]="'common.undo' | transloco" [busy]="busy()" (act)="restore(t)">
        {{ 'removal.removed' | transloco: { name: t.name } }}
      </ui-notice>
    }
    @if (error()) {
      <ui-notice kind="error">{{ error() }}</ui-notice>
    }
  `,
})
export class RemovedNotice {
  private readonly api = inject(Api);
  private readonly last = inject(LastRemoved);
  readonly kind = input.required<RemovableKind>();
  readonly restored = output();
  protected readonly shown = computed(() => {
    const t = this.last.thing();
    return t?.kind === this.kind() ? t : null;
  });
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected async restore(t: Thing) {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.post(`${URLS[t.kind]}/${t.id}/restore`);
      this.last.thing.set(null);
      this.restored.emit();
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }
}

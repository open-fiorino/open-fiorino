import {
  ChangeDetectionStrategy,
  Component,
  inject,
  Injectable,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { Api, errorText } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Form, Notice } from '../../ui';
import { TranslocoPipe } from '@jsverse/transloco';

/** The loan removed last, so the list can offer to bring it back. */
@Injectable({ providedIn: 'root' })
export class RemovedLoan {
  readonly loan = signal<{ id: number; name: string } | null>(null);
}

/** Asks before a loan is removed: what goes with it and what stays. */
@Component({
  selector: 'app-remove-loan',
  imports: [TranslocoPipe, Actions, Button, Dialog, Form],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'loans.removeQuestion' | transloco: { name: loan().name }" [(open)]="open">
      <form [uiForm]="form" (submitted)="remove()">
        <p>{{ 'loans.removeGoes' | transloco }}</p>
        <p>{{ 'loans.removeStays' | transloco }}</p>
        <ui-actions>
          <button uiButton="danger" [busy]="form.busy()">{{ 'loans.removeLoan' | transloco }}</button>
          <button uiButton="link" type="button" (click)="open.set(false)">
            {{ 'common.cancel' | transloco }}
          </button>
        </ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class RemoveLoan {
  private readonly api = inject(Api);
  private readonly last = inject(RemovedLoan);
  protected readonly form = new Submit();
  readonly loan = input.required<{ id: number; name: string }>();
  readonly open = model(false);
  readonly removed = output();

  protected async remove() {
    const { id, name } = this.loan();
    if (!(await this.form.run(() => this.api.delete(`loans/${id}`)))) return;
    this.last.loan.set({ id, name });
    this.open.set(false);
    this.removed.emit();
  }
}

/** Says which loan was removed and brings it back. */
@Component({
  selector: 'app-removed-loan',
  imports: [TranslocoPipe, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (last.loan(); as l) {
      <ui-notice kind="success" [action]="'common.undo' | transloco" [busy]="busy()" (act)="restore(l.id)">
        {{ 'loans.loanRemoved' | transloco: { name: l.name } }}
      </ui-notice>
    }
    @if (error()) {
      <ui-notice kind="error">{{ error() }}</ui-notice>
    }
  `,
})
export class RemovedLoanNotice {
  private readonly api = inject(Api);
  protected readonly last = inject(RemovedLoan);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  readonly restored = output();

  protected async restore(id: number) {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.post(`loans/${id}/restore`);
      this.last.loan.set(null);
      this.restored.emit();
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }
}

import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Card, Notice } from '../../ui';
import type { Account, Wrapper } from '../investments/model';
import { AccountKind } from './account-kind';
import { TranslocoPipe } from '@jsverse/transloco';

/** Accounts whose kind nobody picked: the app took them for regular ones, and taxes depend on it. */
@Component({
  selector: 'app-confirm-kinds',
  imports: [TranslocoPipe, AccountKind, Card, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @for (a of accounts(); track a.id) {
      <ui-card
        [heading]="'import.whatKind' | transloco: { name: a.name }"
        [lead]="'import.whatKindText' | transloco"
        data-testid="confirm-kind"
      >
        <app-account-kind [broker]="a.broker" [kind]="null" (kindChange)="pick(a.id, $event)" />
        @if (form.message()) {
          <ui-notice kind="error">{{ form.message() }}</ui-notice>
        }
      </ui-card>
    }
  `,
})
export class ConfirmKinds {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly accounts = input.required<Account[]>();
  readonly saved = output();

  protected async pick(id: number, wrapper: Wrapper | null) {
    if (!wrapper) return;
    if (await this.form.run(() => this.api.patch(`investments/accounts/${id}`, { wrapper })))
      this.saved.emit();
  }
}

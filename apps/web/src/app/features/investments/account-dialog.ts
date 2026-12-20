import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, Icon, Notice, UiInput } from '../../ui';
import { AccountFields } from './account-fields';
import { type Account, type Wrapper, wrapperLabel } from './model';

/** Adds a brokerage account or changes one; from there it can also be removed. */
@Component({
  selector: 'app-account-dialog',
  imports: [
    AccountFields,
    Actions,
    Button,
    Dialog,
    Field,
    Form,
    FormsModule,
    Icon,
    Notice,
    TranslocoPipe,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog
      [heading]="(account() ? 'investments.changeAccount' : 'investments.addAccount') | transloco"
      [(open)]="open"
    >
      <form [uiForm]="form" (submitted)="save()">
        @if (account() && !account()!.kindConfirmed) {
          <ui-notice>{{ 'investments.checkKind' | transloco }}</ui-notice>
        }
        <div class="form-grid">
          <ui-field [label]="'investments.accountName' | transloco"
            ><input uiInput name="name" required maxlength="60" [(ngModel)]="name"
          /></ui-field>
          <app-account-fields
            [own]="account()?.wrapper ?? null"
            [(broker)]="broker"
            [(brokerName)]="brokerName"
            [(wrapper)]="wrapper"
            [(currency)]="currency"
          />
        </div>
        <ui-actions>
          <button uiButton [busy]="form.busy()">
            {{ (account() ? 'investments.saveAccount' : 'investments.addAccount') | transloco }}
          </button>
          @if (account(); as a) {
            <button uiButton="link" type="button" (click)="open.set(false); remove.emit(a)">
              <ui-icon name="trash" [size]="16" />{{ 'removal.removeAccount' | transloco }}
            </button>
          }
        </ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class AccountDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  /** The one to change; without it a new one is added. */
  readonly account = input<Account | null>(null);
  /** Kind a new account starts with. */
  readonly kind = input<Wrapper | null>(null);
  readonly open = model(false);
  /** True for a new account. */
  readonly saved = output<boolean>();
  readonly remove = output<Account>();

  protected readonly name = signal('');
  protected readonly broker = signal('other');
  protected readonly brokerName = signal('');
  protected readonly wrapper = signal<Wrapper>('regular');
  protected readonly currency = signal('PLN');

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const a = this.account();
        const kind = this.kind();
        this.form.reset();
        this.name.set(a?.name ?? (kind && kind !== 'regular' ? wrapperLabel(kind) : ''));
        this.broker.set(a?.broker ?? 'other');
        this.brokerName.set(a?.brokerName ?? '');
        this.wrapper.set(a?.wrapper ?? kind ?? 'regular');
        this.currency.set(a?.currency ?? 'PLN');
      });
    });
  }

  protected async save() {
    const a = this.account();
    const body = {
      name: this.name().trim(),
      broker: this.broker(),
      ...(this.broker() === 'other' && this.brokerName().trim()
        ? { brokerName: this.brokerName().trim() }
        : {}),
      wrapper: this.wrapper(),
      currency: this.currency(),
    };
    const ok = await this.form.run(() =>
      a ? this.api.patch(`investments/accounts/${a.id}`, body) : this.api.post('investments/accounts', body),
    );
    if (!ok) return;
    this.saved.emit(!a);
    this.open.set(false);
  }
}

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Field, Form, UiInput } from '../../ui';
import type { BankAccount } from '../transactions/model';
import { type Connection, firstChoice, type Goes, type LinkedAccount, nameOf } from './bank-sync-model';

interface Row {
  account: LinkedAccount;
  to: Goes;
  name: string;
}

/** Which account of the app each account of the bank fills: one with the same number is proposed. */
@Component({
  selector: 'app-bank-assign',
  imports: [Actions, Button, Field, Form, FormsModule, TranslocoPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [uiForm]="form" (submitted)="save()">
      @for (r of rows(); track r.account.id) {
        <fieldset>
          <legend>{{ nameOf(r.account) }}</legend>
          <div class="form-grid">
            <ui-field [label]="'bankSync.goesTo' | transloco">
              <select
                uiInput
                [name]="'to' + r.account.id"
                [ngModel]="r.to"
                (ngModelChange)="set(r.account.id, { to: $event })"
              >
                <option value="new">{{ 'import.newAccount' | transloco }}</option>
                @for (a of fitting(r.account); track a.id) {
                  <option [ngValue]="a.id">{{ a.name }}</option>
                }
                <option value="skip">{{ 'bankSync.skip' | transloco }}</option>
              </select>
            </ui-field>
            @if (r.to === 'new') {
              <ui-field [label]="'import.newAccountName' | transloco">
                <input
                  uiInput
                  [name]="'name' + r.account.id"
                  required
                  maxlength="60"
                  [ngModel]="r.name"
                  (ngModelChange)="set(r.account.id, { name: $event })"
                />
              </ui-field>
            }
          </div>
        </fieldset>
      }
      <ui-actions>
        <button uiButton [busy]="form.busy() || busy()">{{ 'bankSync.saveAndFetch' | transloco }}</button>
        <ng-content />
      </ui-actions>
    </form>
  `,
  styles: `
    fieldset {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    legend {
      padding: 0 0 8px;
      font-weight: 500;
      overflow-wrap: anywhere;
    }
  `,
})
export class BankAssign {
  private readonly api = inject(Api);
  readonly connection = input.required<Connection>();
  readonly busy = input(false);
  readonly saved = output<void>();
  protected readonly form = new Submit();
  protected readonly nameOf = nameOf;
  private readonly accounts = get<BankAccount[]>(() => ({ url: 'bank/accounts' }));
  private readonly open = computed(() => (this.accounts.value() ?? []).filter((a) => a.canUpload && !a.cash));
  protected readonly rows = linkedSignal<Row[]>(() =>
    this.connection().accounts.map((account) => ({
      account,
      to: firstChoice(account),
      name: [this.connection().bank, account.ending && `…${account.ending}`]
        .filter(Boolean)
        .join(' ')
        .slice(0, 60),
    })),
  );

  protected fitting(account: LinkedAccount) {
    return this.open().filter((a) => a.currency === account.currency);
  }

  protected set(id: number, change: Partial<Row>) {
    this.rows.update((rows) => rows.map((r) => (r.account.id === id ? { ...r, ...change } : r)));
  }

  protected async save() {
    const accounts = this.rows().map((r) => ({
      id: r.account.id,
      to: r.to,
      ...(r.to === 'new' ? { name: r.name.trim() } : {}),
    }));
    const url = `bank-sync/connections/${this.connection().id}/accounts`;
    if (await this.form.run(() => this.api.put(url, { accounts }))) this.saved.emit();
  }
}

import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, get } from '../../core/api';
import { attempt, type Note, Submit } from '../../core/submit';
import { Actions, Button, Card, Field, Form, Notice, UiInput } from '../../ui';
import { ACCOUNT_CURRENCIES, AccountFields } from '../investments/account-fields';
import { type Account, type Broker, type Portfolio, type Wrapper, WRAPPERS } from '../investments/model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Brokerage accounts: changes are saved as they happen; a new one at any broker. */
@Component({
  selector: 'app-accounts-card',
  imports: [TranslocoPipe, AccountFields, Actions, Button, Card, Field, Form, FormsModule, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      id="rachunki"
      [heading]="'settings.brokerAccounts' | transloco"
      [lead]="'settings.savedAtOnce' | transloco"
    >
      @for (a of mine(); track a.id) {
        <div class="form-grid account">
          <ui-field [label]="'common.name' | transloco"
            ><input uiInput #nameInput [ngModel]="a.name" (change)="save(a, 'name', nameInput.value)"
          /></ui-field>
          <ui-field [label]="'settings.broker' | transloco">
            <select uiInput [ngModel]="a.broker" (ngModelChange)="save(a, 'broker', $event)">
              @for (b of brokers(); track b.id) {
                <option [value]="b.id">{{ b.name }}</option>
              }
            </select>
          </ui-field>
          @if (a.broker === 'other') {
            <ui-field [label]="'settings.brokerName' | transloco"
              ><input
                uiInput
                maxlength="60"
                [ngModel]="a.brokerName ?? ''"
                #brokerInput
                (change)="save(a, 'brokerName', brokerInput.value)"
            /></ui-field>
          }
          <ui-field [label]="'common.kind' | transloco">
            <select
              uiInput
              [ngModel]="a.kindConfirmed ? a.wrapper : ''"
              (ngModelChange)="save(a, 'wrapper', $event)"
            >
              @if (!a.kindConfirmed) {
                <option value="" disabled>{{ 'settings.pickKind' | transloco }}</option>
              }
              @for (w of wrappers; track w.value) {
                <option [value]="w.value">{{ w.label }}</option>
              }
            </select>
          </ui-field>
          <ui-field [label]="'settings.accountCurrency' | transloco">
            <select uiInput [ngModel]="a.currency" (ngModelChange)="save(a, 'currency', $event)">
              @for (c of currencies; track c) {
                <option>{{ c }}</option>
              }
            </select>
          </ui-field>
        </div>
      }
      @if (message(); as m) {
        <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
      }
      <form [uiForm]="form" (submitted)="add()">
        <h3>{{ 'settings.newAccount' | transloco }}</h3>
        <div class="form-grid">
          <ui-field [label]="'settings.accountName' | transloco"
            ><input uiInput name="name" required maxlength="60" [(ngModel)]="name"
          /></ui-field>
          <app-account-fields
            [(broker)]="broker"
            [(brokerName)]="brokerName"
            [(wrapper)]="wrapper"
            [(currency)]="currency"
          />
        </div>
        <ui-actions
          ><button uiButton="secondary" [busy]="form.busy()">
            {{ 'settings.addAccount' | transloco }}
          </button></ui-actions
        >
      </form>
    </ui-card>
  `,
  styles: `
    .account {
      padding-bottom: 16px;
      border-bottom: 1px solid var(--line);
    }
    h3 {
      margin: 0;
      font-size: var(--type-base);
    }
  `,
})
export class AccountsCard {
  private readonly api = inject(Api);
  protected readonly wrappers = WRAPPERS;
  protected readonly currencies = ACCOUNT_CURRENCIES;
  protected readonly form = new Submit();
  protected readonly portfolio = get<Portfolio>(() => ({ url: 'investments/portfolio' }));
  private readonly list = get<{ brokers: Broker[] }>(() => ({ url: 'investments/brokers' }));
  protected readonly brokers = computed(() => (this.list.hasValue() ? this.list.value().brokers : []));
  protected readonly mine = computed(() =>
    this.portfolio.hasValue() ? this.portfolio.value().accounts.filter((a) => a.canChange) : [],
  );
  protected readonly message = signal<Note | null>(null);

  protected readonly name = signal('');
  protected readonly broker = signal('other');
  protected readonly brokerName = signal('');
  protected readonly wrapper = signal<Wrapper>('regular');
  protected readonly currency = signal('PLN');

  protected async save(
    a: Account,
    key: 'name' | 'broker' | 'brokerName' | 'wrapper' | 'currency',
    value: string,
  ) {
    await attempt(
      this.message,
      () => this.api.patch(`investments/accounts/${a.id}`, { [key]: value }),
      tr('common.changesSaved'),
    );
    this.portfolio.reload();
  }

  protected async add() {
    const body = {
      name: this.name().trim(),
      broker: this.broker(),
      brokerName: this.brokerName().trim() || undefined,
      wrapper: this.wrapper(),
      currency: this.currency(),
    };
    if (!(await this.form.run(() => this.api.post('investments/accounts', body)))) return;
    this.name.set('');
    this.form.success.set(tr('settings.accountAdded'));
    this.portfolio.reload();
  }
}

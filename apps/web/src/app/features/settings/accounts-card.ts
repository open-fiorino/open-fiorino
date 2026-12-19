import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText, get } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Field, Form, Notice, UiInput } from '../../ui';
import { ACCOUNT_CURRENCIES, AccountFields } from '../investments/account-fields';
import { type Account, type Broker, type Portfolio, type Wrapper, WRAPPERS } from '../investments/model';

/** Brokerage accounts: changes are saved as they happen; a new one at any broker. */
@Component({
  selector: 'app-accounts-card',
  imports: [AccountFields, Actions, Button, Card, Field, Form, FormsModule, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card id="rachunki" heading="Rachunki maklerskie" lead="Zmiany zapisują się od razu.">
      @for (a of mine(); track a.id) {
        <div class="form-grid account">
          <ui-field label="Nazwa"
            ><input uiInput #nameInput [ngModel]="a.name" (change)="save(a, 'name', nameInput.value)"
          /></ui-field>
          <ui-field label="Makler">
            <select uiInput [ngModel]="a.broker" (ngModelChange)="save(a, 'broker', $event)">
              @for (b of brokers(); track b.id) {
                <option [value]="b.id">{{ b.name }}</option>
              }
            </select>
          </ui-field>
          @if (a.broker === 'other') {
            <ui-field label="Nazwa maklera"
              ><input
                uiInput
                maxlength="60"
                [ngModel]="a.brokerName ?? ''"
                #brokerInput
                (change)="save(a, 'brokerName', brokerInput.value)"
            /></ui-field>
          }
          <ui-field label="Rodzaj">
            <select uiInput [ngModel]="a.wrapper" (ngModelChange)="save(a, 'wrapper', $event)">
              @for (w of wrappers; track w.value) {
                <option [value]="w.value">{{ w.label }}</option>
              }
            </select>
          </ui-field>
          <ui-field label="Waluta rachunku">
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
        <h3>Nowy rachunek</h3>
        <div class="form-grid">
          <ui-field label="Nazwa rachunku"
            ><input uiInput name="name" required maxlength="60" [(ngModel)]="name"
          /></ui-field>
          <app-account-fields
            [(broker)]="broker"
            [(brokerName)]="brokerName"
            [(wrapper)]="wrapper"
            [(currency)]="currency"
          />
        </div>
        <ui-actions><button uiButton="secondary" [busy]="form.busy()">Dodaj rachunek</button></ui-actions>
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
      font-size: 1rem;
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
  protected readonly message = signal<{ kind: 'success' | 'error'; text: string } | null>(null);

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
    try {
      await this.api.patch(`investments/accounts/${a.id}`, { [key]: value });
      this.message.set({ kind: 'success', text: 'Zapisane.' });
    } catch (e) {
      this.message.set({ kind: 'error', text: errorText(e) });
    }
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
    this.form.success.set('Rachunek dodany. Transakcje dopiszesz w Inwestycjach albo przez agenta.');
    this.portfolio.reload();
  }
}

import { ChangeDetectionStrategy, Component, computed, effect, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { get } from '../../core/api';
import { Field, UiInput } from '../../ui';
import { type Broker, type Wrapper, WRAPPERS } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

export const ACCOUNT_CURRENCIES = ['PLN', 'EUR', 'USD', 'GBP', 'CZK', 'HUF', 'RON', 'CHF'];

/** Broker, its own name for "Inny", kind and currency of a new brokerage account, inside a parent form. */
@Component({
  selector: 'app-account-fields',
  imports: [TranslocoPipe, Field, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { style: 'display: contents' },
  template: `
    <ui-field [label]="'investments.broker' | transloco">
      <select uiInput name="broker" [(ngModel)]="broker">
        @for (b of brokers(); track b.id) {
          <option [value]="b.id">{{ b.name }}</option>
        }
      </select>
    </ui-field>
    @if (broker() === 'other') {
      <ui-field
        [label]="'investments.brokerName' | transloco"
        [example]="'investments.brokerNameHint' | transloco"
        ><input uiInput name="brokerName" maxlength="60" [(ngModel)]="brokerName"
      /></ui-field>
    }
    <ui-field [label]="'investments.accountKind' | transloco">
      <select uiInput name="wrapper" [(ngModel)]="wrapper">
        @for (w of wrappers(); track w.value) {
          <option [value]="w.value">{{ w.label }}</option>
        }
      </select>
    </ui-field>
    <ui-field [label]="'investments.accountCurrency' | transloco">
      <select uiInput name="currency" [(ngModel)]="currency">
        @for (c of currencies; track c) {
          <option>{{ c }}</option>
        }
      </select>
    </ui-field>
  `,
})
export class AccountFields {
  readonly broker = model('other');
  readonly brokerName = model('');
  readonly wrapper = model<Wrapper>('regular');
  readonly currency = model('PLN');
  /** Kind the account has already: offered also when the broker is not known to have it. */
  readonly own = input<Wrapper | null>(null);

  protected readonly currencies = ACCOUNT_CURRENCIES;
  private readonly list = get<{ brokers: Broker[] }>(() => ({ url: 'investments/brokers' }));
  protected readonly brokers = computed(() => (this.list.hasValue() ? this.list.value().brokers : []));
  protected readonly wrappers = computed(() => {
    const types = this.brokers().find((b) => b.id === this.broker())?.types;
    return types ? WRAPPERS.filter((w) => types.includes(w.value) || w.value === this.own()) : WRAPPERS;
  });

  constructor() {
    effect(() => {
      const offered = this.wrappers();
      if (!offered.some((w) => w.value === this.wrapper())) this.wrapper.set('regular');
    });
  }
}

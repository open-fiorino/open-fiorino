import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { type Wrapper, WRAPPERS } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Narrows every screen of the section to one account or one type of accounts. */
@Component({
  selector: 'app-account-select',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <select
      [attr.aria-label]="'investments.accounts' | transloco"
      #s
      [value]="value()"
      (change)="pick(s.value)"
    >
      <option value="" [selected]="value() === ''">{{ 'investments.allAccounts' | transloco }}</option>
      @if (types().length > 1) {
        <optgroup [label]="'common.kind' | transloco">
          @for (t of types(); track t.value) {
            <option [value]="t.value" [selected]="value() === t.value">{{ t.label }}</option>
          }
        </optgroup>
      }
      <optgroup [label]="'investments.account' | transloco">
        @for (a of store.accounts(); track a.id) {
          <option [value]="a.id" [selected]="value() === '' + a.id">
            {{ a.name }}{{ a.brokerLabel === a.name ? '' : ' · ' + a.brokerLabel }}
          </option>
        }
      </optgroup>
    </select>
  `,
  styles: `
    select {
      width: 240px;
    }
    @media (max-width: 760px) {
      select {
        width: 100%;
      }
    }
  `,
})
export class AccountSelect {
  protected readonly store = inject(InvestmentsStore);
  protected readonly value = computed(() => String(this.store.account() ?? this.store.type() ?? ''));
  protected readonly types = computed(() => {
    const present = new Set(this.store.accounts().map((a) => a.wrapper));
    return WRAPPERS.filter((w) => present.has(w.value)).map((w) => ({
      value: w.value,
      label: w.value === 'regular' ? tr('investments.regularAccounts') : w.label,
    }));
  });

  protected pick(value: string) {
    if (WRAPPERS.some((w) => w.value === value)) this.store.pickType(value as Wrapper);
    else this.store.pickAccount(Number(value) || null);
  }
}

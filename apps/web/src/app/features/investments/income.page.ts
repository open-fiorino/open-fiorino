import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DividendsCards } from './dividends-cards';
import { IncomeCard } from './income-card';
import { InvestmentsStore } from './store';

@Component({
  selector: 'app-income-page',
  imports: [DividendsCards, IncomeCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <app-income-card [account]="store.account()" [accountType]="store.type()" [version]="store.version()" />
    <app-dividends-cards />
  `,
})
export class IncomePage {
  protected readonly store = inject(InvestmentsStore);
}

import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IncomeCard } from './income-card';
import { InvestmentsStore } from './store';

@Component({
  selector: 'app-income-page',
  imports: [IncomeCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-income-card
    [account]="store.account()"
    [accountType]="store.type()"
    [version]="store.version()"
  />`,
})
export class IncomePage {
  protected readonly store = inject(InvestmentsStore);
}

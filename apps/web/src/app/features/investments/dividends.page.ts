import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DividendsCard } from './dividends-card';
import { InvestmentsStore } from './store';

@Component({
  selector: 'app-dividends-page',
  imports: [DividendsCard],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-dividends-card
    [account]="store.account()"
    [accountType]="store.type()"
    [version]="store.version()"
  />`,
})
export class DividendsPage {
  protected readonly store = inject(InvestmentsStore);
}

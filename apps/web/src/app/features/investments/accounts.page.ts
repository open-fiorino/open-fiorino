import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Card, Empty, Notice } from '../../ui';
import { ReliefBars } from '../tax/relief-bars';
import { AccountGroups } from './account-groups';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';

/** Every account with its value, then this year's limits of the tax-free ones. */
@Component({
  selector: 'app-accounts-page',
  imports: [TranslocoPipe, AccountGroups, Card, Empty, Notice, ReliefBars],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (stated()) {
      <ui-notice>
        {{ 'investments.statedExplained' | transloco }}
      </ui-notice>
    }
    <ui-card [heading]="'investments.accounts' | transloco" [lead]="'investments.accountsLead' | transloco">
      @if (store.accounts().length) {
        <app-account-groups
          [accounts]="store.accounts()"
          [selected]="store.account()"
          [currency]="store.unit()"
          (pick)="open($event)"
        />
      } @else {
        <ui-empty
          small
          icon="chart"
          [heading]="'investments.noAccounts' | transloco"
          [text]="'investments.noAccountsText' | transloco"
        />
      }
    </ui-card>
    <app-relief-bars />
  `,
})
export class AccountsPage {
  protected readonly store = inject(InvestmentsStore);
  private readonly router = inject(Router);
  protected readonly stated = computed(() => this.store.accounts().some((a) => a.stated));

  protected open(id: number) {
    void this.router.navigate(['/investments'], { queryParams: { account: id } });
  }
}

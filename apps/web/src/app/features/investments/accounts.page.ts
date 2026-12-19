import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Card, Empty, Notice } from '../../ui';
import { ReliefBars } from '../tax/relief-bars';
import { AccountGroups } from './account-groups';
import { InvestmentsStore } from './store';

/** Every account with its value, then this year's limits of the tax-free ones. */
@Component({
  selector: 'app-accounts-page',
  imports: [AccountGroups, Card, Empty, Notice, ReliefBars],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (stated()) {
      <ui-notice>
        Rachunki takie jak PPK znamy tylko z wartości na dany dzień. Ich zmiana obejmuje wpłaty, więc w wyniku
        liczymy ją jako koszt, nie jako zysk.
      </ui-notice>
    }
    <ui-card heading="Rachunki" lead="Wybierz rachunek, żeby zobaczyć tylko jego wynik.">
      @if (store.accounts().length) {
        <app-account-groups
          [accounts]="store.accounts()"
          [selected]="store.account()"
          [currency]="store.unit()"
          (pick)="open($event)"
        />
      } @else {
        <ui-empty
          icon="chart"
          heading="Nie ma jeszcze rachunków"
          text="Rachunek powstaje razem z pierwszym plikiem od maklera albo pierwszą transakcją."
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

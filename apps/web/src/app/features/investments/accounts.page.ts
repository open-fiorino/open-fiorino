import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Card, Empty, Notice } from '../../ui';
import { RemoveDialog, RemovedNotice, type Thing } from '../removal/removal';
import { ReliefBars } from '../tax/relief-bars';
import { AccountGroups } from './account-groups';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';

/** Every account with its value, then this year's limits of the tax-free ones. */
@Component({
  selector: 'app-accounts-page',
  imports: [TranslocoPipe, AccountGroups, Card, Empty, Notice, ReliefBars, RemoveDialog, RemovedNotice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <app-removed-notice kind="broker" (restored)="store.reload()" />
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
          [removable]="true"
          (remove)="picked.set({ kind: 'broker', id: $event.id, name: $event.name }); removing.set(true)"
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
    @if (picked(); as t) {
      <app-remove-dialog [thing]="t" [(open)]="removing" (removed)="store.reload()" />
    }
  `,
})
export class AccountsPage {
  protected readonly store = inject(InvestmentsStore);
  protected readonly picked = signal<Thing | null>(null);
  protected readonly removing = signal(false);
  private readonly router = inject(Router);
  protected readonly stated = computed(() => this.store.accounts().some((a) => a.stated));

  protected open(id: number) {
    void this.router.navigate(['/investments'], { queryParams: { account: id } });
  }
}

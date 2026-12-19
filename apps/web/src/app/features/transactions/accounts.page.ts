import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { TRANSACTION_TABS } from '../../shell/nav';
import { Button, Card, Empty, Notice, PageHeader, Skeleton, Tabs } from '../../ui';
import { BankAccounts } from './bank-accounts';
import type { BankAccount } from './model';

@Component({
  selector: 'app-bank-accounts-page',
  imports: [BankAccounts, Button, Card, Empty, Notice, PageHeader, RouterLink, Skeleton, Tabs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <ui-page-header heading="Transakcje" lead="Konta, z których są transakcje, i ich salda." />
    <ui-tabs label="Transakcje" [tabs]="tabs" />
    @if (message()) {
      <ui-notice kind="success">{{ message() }}</ui-notice>
    }
    @if (list.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
    @if (accounts(); as a) {
      @if (a.length) {
        <app-bank-accounts [accounts]="a" (changed)="message.set('Saldo zapisane.'); list.reload()" />
      } @else {
        <ui-card>
          <ui-empty
            icon="receipt"
            heading="Nie ma jeszcze kont"
            text="Konto powstaje samo z pierwszego wyciągu z banku."
          >
            @if (canWrite()) {
              <a uiButton routerLink="/import">Wgraj wyciąg</a>
            }
          </ui-empty>
        </ui-card>
      }
    } @else if (!list.error()) {
      <ui-card><ui-skeleton [block]="200" /></ui-card>
    }
  `,
})
export class BankAccountsPage {
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly errorText = errorText;
  protected readonly tabs = TRANSACTION_TABS;
  protected readonly message = signal('');
  protected readonly list = get<BankAccount[]>(() => ({ url: 'bank/accounts' }));
  protected readonly accounts = latest(this.list);
}

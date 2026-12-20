import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { TRANSACTION_TABS } from '../../shell/nav';
import { Button, Card, Empty, Notice, PageHeader, Skeleton, Tabs } from '../../ui';
import { RemovedNotice } from '../removal/removal';
import { BankAccounts } from './bank-accounts';
import type { BankAccount } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { ScreenSettings } from '../settings/screen-settings';

@Component({
  selector: 'app-bank-accounts-page',
  imports: [
    ScreenSettings,
    TranslocoPipe,
    BankAccounts,
    Button,
    Card,
    Empty,
    Notice,
    PageHeader,
    RemovedNotice,
    RouterLink,
    Skeleton,
    Tabs,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <ui-page-header
      [heading]="'common.accounts' | transloco"
      [lead]="'transactions.accountsLead' | transloco"
    >
      <app-screen-settings
        [screen]="'transactions.heading' | transloco"
        [reminders]="['statement']"
        [links]="['rules']"
      />
    </ui-page-header>
    <ui-tabs [label]="'transactions.heading' | transloco" [tabs]="tabs" />
    <app-removed-notice kind="bank" (restored)="list.reload()" />
    @if (message()) {
      <ui-notice kind="success">{{ message() }}</ui-notice>
    }
    @if (list.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
    @if (accounts(); as a) {
      @if (a.length) {
        <app-bank-accounts [accounts]="a" (changed)="saved()" (removed)="message.set(''); list.reload()" />
      } @else {
        <ui-card>
          <ui-empty
            icon="receipt"
            [heading]="'transactions.noAccounts' | transloco"
            [text]="'transactions.noAccountsText' | transloco"
          >
            @if (canImport()) {
              <a uiButton routerLink="/import" [queryParams]="{ from: 'bank' }">{{
                'common.uploadStatement' | transloco
              }}</a>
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
  protected readonly canImport = inject(Auth).canImport;
  protected readonly errorText = errorText;
  protected readonly tabs = TRANSACTION_TABS;
  protected readonly message = signal('');
  protected readonly list = get<BankAccount[]>(() => ({ url: 'bank/accounts' }));
  protected readonly accounts = latest(this.list);

  protected saved() {
    this.message.set(tr('transactions.balanceSaved'));
    this.list.reload();
  }
}

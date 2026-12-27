import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { TRANSACTION_VIEWS } from '../../shell/nav';
import { Button, Card, Empty, Notice, Skeleton } from '../../ui';
import { RemovedNotice } from '../removal/removal';
import { BankAccounts } from './bank-accounts';
import type { BankAccount } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { ScreenSettings } from '../settings/screen-settings';
import { SignsCard } from '../badges/sign';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

@Component({
  selector: 'app-bank-accounts-page',
  imports: [
    SignsCard,
    Failure,
    Header,
    HeaderAction,
    ScreenSettings,
    TranslocoPipe,
    BankAccounts,
    Button,
    Card,
    Empty,
    Notice,
    RemovedNotice,
    RouterLink,
    Skeleton,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <app-header [heading]="'transactions.heading' | transloco" [views]="views">
      <button
        appMore
        icon="gear"
        [label]="'common.settings' | transloco"
        type="button"
        aria-haspopup="dialog"
        (click)="settings.open.set(true)"
      ></button>
    </app-header>
    <app-screen-settings
      #settings
      [screen]="'transactions.heading' | transloco"
      [reminders]="['statement']"
      [links]="['envelopes']"
    />
    <app-removed-notice kind="bank" (restored)="list.reload()" />
    @if (message()) {
      <ui-notice kind="success">{{ message() }}</ui-notice>
    }
    @if (list.error()) {
      <app-failure [of]="list" />
    }
    @if (accounts(); as a) {
      @if (a.length) {
        <app-bank-accounts [accounts]="a" (changed)="saved()" (removed)="message.set(''); list.reload()" />
        <app-signs-card [of]="['safetyCushion', 'city']" />
      } @else {
        <ui-card>
          <ui-empty
            scene="accounts"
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
  protected readonly views = TRANSACTION_VIEWS;
  protected readonly message = signal('');
  protected readonly list = get<BankAccount[]>(() => ({ url: 'bank/accounts' }));
  protected readonly accounts = latest(this.list);

  protected saved() {
    this.message.set(tr('transactions.balanceSaved'));
    this.list.reload();
  }
}

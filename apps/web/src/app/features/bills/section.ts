import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { Auth } from '../../core/auth';
import { errorText, get } from '../../core/api';
import { BILL_TABS } from '../../shell/nav';
import { sectionTitle } from '../../shell/section-title';
import { Button, Card, Empty, Icon, Notice, PageHeader, Skeleton, Tabs } from '../../ui';
import { BillDialog } from './bill-dialog';
import { BillForm } from './bill-form';
import { BillsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { ScreenSettings } from '../settings/screen-settings';

/** Frame of the bills: title, tabs, the message after a change and the windows any screen may open. */
@Component({
  selector: 'app-bills-section',
  imports: [
    ScreenSettings,
    TranslocoPipe,
    BillDialog,
    BillForm,
    Button,
    Card,
    Empty,
    Icon,
    Notice,
    PageHeader,
    RouterLink,
    RouterOutlet,
    Skeleton,
    Tabs,
  ],
  providers: [BillsStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header [heading]="title()" [lead]="'bills.lead' | transloco">
        <app-screen-settings [screen]="'bills.heading' | transloco" [reminders]="['payment']" />
        @if (store.canWrite()) {
          <button uiButton type="button" (click)="store.adding.set(true)">
            <ui-icon name="plus" />{{ 'bills.addBill' | transloco }}
          </button>
        }
      </ui-page-header>
      <ui-tabs [label]="'bills.bills' | transloco" [tabs]="tabs" />

      @if (store.message()) {
        <ui-notice kind="success">{{ store.message() }}</ui-notice>
      }
      @if (store.overview.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (store.data()) {
        @if (store.empty()) {
          <ui-card>
            <ui-empty
              icon="receipt"
              [heading]="'bills.none' | transloco"
              [text]="canImport() ? ('bills.noneText' | transloco) : ''"
            >
              @if (canImport()) {
                <a uiButton="secondary" routerLink="/import" [queryParams]="{ from: 'bank' }">{{
                  'common.uploadStatement' | transloco
                }}</a>
              }
              @if (store.canWrite()) {
                <button uiButton type="button" (click)="store.adding.set(true)">
                  {{ 'bills.addBill' | transloco }}
                </button>
              }
            </ui-empty>
          </ui-card>
        } @else {
          <router-outlet />
        }
      } @else if (!store.overview.error()) {
        <ui-card><ui-skeleton [block]="320" /></ui-card>
      }
    </div>

    @if (store.canWrite()) {
      <app-bill-form
        [(open)]="store.adding"
        [accounts]="fullAccounts()"
        [categories]="categories.value() ?? []"
        (saved)="store.refresh($event)"
      />
    }
    <app-bill-dialog
      [(open)]="store.details"
      [bill]="store.chosen()"
      [canChange]="store.canWrite()"
      (saved)="store.refresh($event)"
    />
  `,
  styles: `
    router-outlet {
      position: absolute;
    }
  `,
})
export class BillsSection {
  protected readonly store = inject(BillsStore);
  protected readonly canImport = inject(Auth).canImport;
  protected readonly errorText = errorText;
  protected readonly tabs = BILL_TABS;
  protected readonly title = sectionTitle(tr('bills.heading'), BILL_TABS);
  private readonly accounts = get<{ id: number; name: string; level: string }[]>(() => ({
    url: 'bank/accounts',
  }));
  protected readonly categories = get<{ id: number; name: string }[]>(() => ({ url: 'bank/categories' }));
  protected readonly fullAccounts = computed(() =>
    (this.accounts.value() ?? []).filter((a) => a.level === 'full'),
  );
}

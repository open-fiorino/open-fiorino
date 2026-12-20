import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { errorText } from '../../core/api';
import { Auth } from '../../core/auth';
import { INVESTMENT_TABS } from '../../shell/nav';
import { sectionTitle } from '../../shell/section-title';
import { Button, Card, day, Empty, Icon, Notice, PageHeader, Segmented, Skeleton, Tabs } from '../../ui';
import { AccountSelect } from './account-select';
import { AddTradeDialog } from './add-trade-dialog';
import { OperationPanel } from './operation-panel';
import { PriceSourceDialog } from './price-source-dialog';
import { MONEY } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Frame of the section: its title, tabs and picked accounts, and the windows any of its screens may open. */
@Component({
  selector: 'app-investments-section',
  imports: [
    TranslocoPipe,
    AccountSelect,
    AddTradeDialog,
    Button,
    Card,
    Empty,
    Icon,
    Notice,
    OperationPanel,
    PageHeader,
    PriceSourceDialog,
    RouterLink,
    RouterOutlet,
    Segmented,
    Skeleton,
    Tabs,
  ],
  providers: [InvestmentsStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header [heading]="title()" [lead]="'investments.asOf' | transloco: { today: today }">
        @if (canWrite()) {
          <button uiButton="secondary" type="button" (click)="store.adding.set(true)">
            <ui-icon name="plus" />{{ 'investments.addTransaction' | transloco }}
          </button>
        }
        @if (canImport()) {
          <a uiButton routerLink="/import"
            ><ui-icon name="import" />{{ 'investments.uploadFile' | transloco }}</a
          >
        }
      </ui-page-header>

      <ui-tabs [label]="'common.investments' | transloco" [tabs]="tabs" [query]="store.scope()" />
      @if (store.p()?.totals) {
        <div class="bar">
          @if (store.accounts().length > 1) {
            <app-account-select />
          }
          <ui-segmented
            [label]="'investments.currency' | transloco"
            [options]="currencies"
            [value]="store.money()"
            (valueChange)="store.pickMoney($event)"
          />
        </div>
      }

      @if (unsure()) {
        <ui-notice>
          {{ 'investments.kindsUnknown' | transloco: { names: unsure() } }}
          <a routerLink="/settings/investing" fragment="rachunki">{{ 'investments.setKinds' | transloco }}</a>
        </ui-notice>
      }
      @if (store.portfolio.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (store.p(); as p) {
        @if (p.syncing) {
          <ui-notice>{{ 'investments.loadingPrices' | transloco }}</ui-notice>
        }
        @if (p.incomplete.length) {
          <ui-notice kind="warning">
            {{ 'investments.incompleteHistory' | transloco }} <strong>{{ p.incomplete.join(', ') }}</strong>
            {{ 'investments.incompleteHistoryText' | transloco }}
          </ui-notice>
        }
        @if (p.totals || standalone()) {
          <router-outlet />
        } @else {
          <ui-card>
            <ui-empty
              icon="chart"
              [heading]="'investments.emptyHeading' | transloco"
              [text]="
                canImport() ? ('investments.emptyText' | transloco) : ('investments.emptyViewer' | transloco)
              "
            >
              @if (canImport()) {
                <a uiButton routerLink="/import">{{ 'investments.uploadBrokerFile' | transloco }}</a>
              }
              @if (canWrite()) {
                <button uiButton="secondary" type="button" (click)="store.adding.set(true)">
                  {{ 'investments.addManually' | transloco }}
                </button>
              }
            </ui-empty>
          </ui-card>
        }
      } @else if (!store.portfolio.error()) {
        <ui-card><ui-skeleton [block]="260" /></ui-card>
      }
    </div>

    <app-operation-panel />
    <app-add-trade-dialog
      [accounts]="store.p()?.accounts ?? []"
      [preset]="store.newKind()"
      [(open)]="store.adding"
      (saved)="store.reload()"
    />
    <app-price-source-dialog
      [holding]="store.fixing()"
      [open]="!!store.fixing()"
      (openChange)="$event || store.fixing.set(null)"
      (saved)="store.reload()"
    />
  `,
  styles: `
    /* An empty element, but the column would give it a gap. */
    router-outlet {
      position: absolute;
    }
    .bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px 24px;
    }
    .bar ui-segmented:only-child {
      margin-left: auto;
    }
    @media (max-width: 760px) {
      .bar > * {
        flex: 1 1 100%;
      }
    }
  `,
})
export class InvestmentsSection {
  protected readonly store = inject(InvestmentsStore);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly canImport = inject(Auth).canImport;
  protected readonly errorText = errorText;
  protected readonly tabs = INVESTMENT_TABS;
  protected readonly title = sectionTitle(tr('common.investments'), INVESTMENT_TABS);
  protected readonly currencies = MONEY;
  /** Names of accounts whose kind nobody set yet; they count as regular ones. */
  protected readonly unsure = computed(() =>
    (this.store.p()?.accounts ?? [])
      .filter((a) => !a.kindConfirmed && a.canChange)
      .map((a) => a.name)
      .join(', '),
  );
  protected readonly today = day(new Date().toISOString());

  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  /** Screens that have something to show before the first purchase: deposits, accounts and limits. */
  protected readonly standalone = computed(() => /^\/investments\/(operations|accounts)/.test(this.url()));
}

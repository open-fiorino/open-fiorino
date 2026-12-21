import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { Failure } from '../../core/failure';
import { Auth } from '../../core/auth';
import { Features } from '../../core/features';
import type { ReminderKind } from '../../core/reminders';
import { ScreenSettings } from '../settings/screen-settings';
import { INVESTMENTS } from '../../shell/nav';
import { Button, Card, day, Empty, Notice, Segmented, Skeleton } from '../../ui';
import { AccountSelect } from './account-select';
import { AddTradeDialog } from './add-trade-dialog';
import { OperationPanel } from './operation-panel';
import { PriceSourceDialog } from './price-source-dialog';
import { MONEY } from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { today } from '../../core/today';
import { Header, type View } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

/** Frame of the section: its title and picked accounts, and the windows any of its screens may open. */
@Component({
  selector: 'app-investments-section',
  imports: [
    Failure,
    Header,
    HeaderAction,
    TranslocoPipe,
    AccountSelect,
    AddTradeDialog,
    Button,
    Card,
    Empty,
    Notice,
    OperationPanel,
    PriceSourceDialog,
    RouterLink,
    ScreenSettings,
    RouterOutlet,
    Segmented,
    Skeleton,
  ],
  providers: [InvestmentsStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="title()" [asOf]="asOf()" [views]="views()">
        @if (canWrite()) {
          <button
            appMore
            icon="plus"
            [label]="'investments.addTransaction' | transloco"
            type="button"
            (click)="store.add()"
          ></button>
        }
        @if (canImport()) {
          <a appMain icon="import" [label]="'investments.uploadFile' | transloco" routerLink="/import"></a>
        }
        @if (remindersHere().length) {
          <button
            appMore
            icon="gear"
            [label]="'common.settings' | transloco"
            type="button"
            aria-haspopup="dialog"
            (click)="settings.open.set(true)"
          ></button>
        }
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
      </app-header>
      <app-screen-settings #settings [screen]="title()" [reminders]="remindersHere()" />

      @if (unsure()) {
        <ui-notice>
          {{ 'investments.kindsUnknown' | transloco: { names: unsure()!.names } }}
          <a routerLink="/investments/accounts" [queryParams]="{ edit: unsure()!.id }">{{
            'investments.setKinds' | transloco
          }}</a>
        </ui-notice>
      }
      @if (store.portfolio.error()) {
        <app-failure [of]="store.portfolio" />
      }
      @if (store.p(); as p) {
        @if (p.syncing) {
          <ui-notice>{{ 'investments.loadingPrices' | transloco }}</ui-notice>
        }
        @if (p.prices.source === 'off' && untyped()) {
          <ui-notice>{{ 'investments.pricesOff' | transloco }}</ui-notice>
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
              scene="investments"
              [heading]="'investments.emptyHeading' | transloco"
              [text]="
                canImport() ? ('investments.emptyText' | transloco) : ('investments.emptyViewer' | transloco)
              "
            >
              @if (canImport()) {
                <a uiButton routerLink="/import">{{ 'investments.uploadBrokerFile' | transloco }}</a>
              }
              @if (canWrite()) {
                <button uiButton="secondary" type="button" (click)="store.add()">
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
      [draft]="store.draft()"
      [(open)]="store.adding"
      (saved)="store.reload()"
    />
    <app-price-source-dialog
      [holding]="store.fixing()"
      [source]="store.p()?.prices ?? null"
      [start]="store.fixingBy()"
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
      min-width: 0;
      max-width: 100%;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px 24px;
    }
    @media (max-width: 760px) {
      .bar > * {
        flex: 1 1 100%;
        min-width: 0;
      }
    }
  `,
})
export class InvestmentsSection {
  protected readonly store = inject(InvestmentsStore);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly canImport = inject(Auth).canImport;
  /** The open share by its name, any other screen as the menu calls it. */
  protected readonly title = computed(
    () =>
      this.store.share() ??
      INVESTMENTS.find((t) => this.url().split(/[?#]/)[0] === t.path)?.label ??
      tr('common.investments'),
  );
  /** What was picked on a view goes along to the next one: a kind of assets, a year of results. */
  protected readonly views = computed<View[]>(() => {
    const path = this.url().split(/[?#]/)[0]!;
    const { kind = null, year = null } = this.router.parseUrl(this.url()).queryParams;
    if (path === '/investments/assets')
      return [
        { path, label: tr('common.list'), query: { view: null, kind } },
        { path, label: tr('investments.map'), query: { view: 'map', kind } },
        { path, label: tr('investments.mix'), query: { view: 'mix', kind } },
      ];
    if (path === '/investments/results')
      return [
        { path, label: tr('investments.gainAndLoss'), query: { view: null, year } },
        { path, label: tr('investments.sold'), query: { view: 'sold', year } },
      ];
    return [];
  });
  private readonly features = inject(Features);
  /** Kinds of reminders the open screen is about: the limits, and the alerts of one share. */
  protected readonly remindersHere = computed<ReminderKind[]>(() => {
    if (this.features.on('tax') && this.url().startsWith('/investments/accounts')) return ['ike'];
    return /^\/investments\/assets\/\d/.test(this.url()) ? ['price'] : [];
  });
  protected readonly currencies = MONEY;
  /** Names of accounts whose kind nobody set yet; they count as regular ones. */
  protected readonly unsure = computed(() => {
    const some = (this.store.p()?.accounts ?? []).filter((a) => !a.kindConfirmed && a.canChange);
    return some.length ? { id: some[0]!.id, names: some.map((a) => a.name).join(', ') } : null;
  });
  /** Nobody is asked about shares here, and some share has neither a quote nor a typed price. */
  protected readonly untyped = computed(() =>
    (this.store.p()?.holdings ?? []).some((h) => !h.bond && h.quantity > 0 && h.priceSource === 'traded'),
  );
  /** The day of the newest price, when it is not today's. */
  protected readonly asOf = computed(() => {
    const dates = (this.store.p()?.holdings ?? [])
      .filter((h) => h.priceSource !== 'traded')
      .map((h) => h.priceDate);
    const last = dates.reduce((a, b) => (a > b ? a : b), '');
    return last && last < today() ? tr('investments.asOf', { today: day(last) }) : '';
  });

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

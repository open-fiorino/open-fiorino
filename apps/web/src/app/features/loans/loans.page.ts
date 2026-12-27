import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { get } from '../../core/api';
import { Auth } from '../../core/auth';
import {
  Button,
  Card,
  day,
  Empty,
  Icon,
  money,
  MoneyPipe,
  month,
  PercentPipe,
  Pill,
  Skeleton,
  Stat,
  Stats,
} from '../../ui';
import { LOAN_VIEWS } from '../../shell/nav';
import { type Lease, leaseLeft } from '../business/model';
import { activeLoans, type LoanSummary } from './model';
import { RemovedNotice } from '../removal/removal';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { ScreenSettings } from '../settings/screen-settings';
import { SignsCard } from '../badges/sign';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

/** A business's lease as the loans list shows it, beside the household's loans. */
interface BusinessLease extends Lease {
  businessId: number;
  business: string;
  owner: string;
}

@Component({
  selector: 'app-loans-page',
  imports: [
    SignsCard,
    Failure,
    Header,
    HeaderAction,
    ScreenSettings,
    TranslocoPipe,
    Stats,
    Button,
    Card,
    Empty,
    Icon,
    MoneyPipe,
    PercentPipe,
    Pill,
    RemovedNotice,
    RouterLink,
    Skeleton,
    Stat,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <app-header [heading]="'loans.heading' | transloco" [views]="several() ? views : []">
        @if (canWrite()) {
          <a appMain icon="plus" [label]="'common.addLoan' | transloco" routerLink="/loans/new"></a>
        }
        <button
          appMore
          icon="gear"
          [label]="'common.settings' | transloco"
          type="button"
          aria-haspopup="dialog"
          (click)="settings.open.set(true)"
        ></button>
      </app-header>
      <app-screen-settings #settings [screen]="'loans.heading' | transloco" [reminders]="['loan', 'rate']" />

      <app-removed-notice kind="loan" (restored)="loans.reload()" />
      @if (loans.error()) {
        <app-failure [of]="loans" />
      }
      @if (loans.hasValue()) {
        @for (l of loans.value(); track l.id) {
          <ui-card [class.whole]="l.level === 'full'">
            <header class="name">
              <div>
                <h2>
                  @if (l.level === 'full') {
                    <a class="open" [routerLink]="['/loans', l.id]">{{ l.name }}</a>
                  } @else {
                    {{ l.name }}
                  }
                </h2>
                @if (l.bank) {
                  <p class="meta">{{ l.bank }}</p>
                }
              </div>
              @if (l.level === 'full') {
                <ui-icon name="right" />
              }
            </header>
            <ui-stats>
              @if (l.level === 'full') {
                <ui-stat
                  [label]="'loans.leftToPay' | transloco"
                  [note]="'loans.borrowedNote' | transloco: { amount: plain(l.amount) }"
                  >{{ l.balance | money }}</ui-stat
                >
                <ui-stat
                  [label]="'loans.installment' | transloco"
                  [note]="l.leftCount ? ('loans.nextInline' | transloco) : ('loans.lastInline' | transloco)"
                  >{{ l.payment | money }}</ui-stat
                >
                <ui-stat [label]="'loans.repaid' | transloco" [note]="ending(l.leftCount, l.end)">{{
                  1 - l.balance / l.amount | pct
                }}</ui-stat>
              } @else {
                <ui-stat [label]="'loans.leftToPay' | transloco">{{ l.balance | money }}</ui-stat>
                @if (l.balance > 0) {
                  <ui-stat
                    [label]="'loans.installment' | transloco"
                    [note]="l.dueDate ? ('loans.nextOn' | transloco: { date: dayOf(l.dueDate) }) : ''"
                    >{{ l.payment | money }}</ui-stat
                  >
                }
              }
            </ui-stats>
            @if (l.level === 'balance') {
              <p class="meta note">{{ 'loans.balanceOnly' | transloco }}</p>
            }
          </ui-card>
        } @empty {
          @if (leases.error() || (leases.hasValue() && !leases.value().length)) {
            <ui-card>
              <ui-empty
                scene="loans"
                [heading]="'loans.emptyHeading' | transloco"
                [text]="canWrite() ? ('loans.emptyText' | transloco) : ('loans.emptyViewer' | transloco)"
              >
                @if (canWrite()) {
                  <a uiButton routerLink="/loans/new">{{ 'common.addLoan' | transloco }}</a>
                }
              </ui-empty>
            </ui-card>
          }
        }
        @if (leases.hasValue() && leases.value().length) {
          <h2 class="group">{{ 'loans.businessLeases' | transloco }}</h2>
          @for (l of leases.value(); track l.id) {
            <ui-card class="whole">
              <header class="name">
                <div>
                  <h2>
                    <a class="open" routerLink="/businesses" [queryParams]="{ business: l.businessId }">{{
                      l.name
                    }}</a>
                  </h2>
                  <p class="meta">{{ leaseLead(l) }}</p>
                </div>
                <span class="tools"
                  ><ui-pill>{{ 'loans.businessInline' | transloco }}</ui-pill
                  ><ui-icon name="right"
                /></span>
              </header>
              <ui-stats>
                <ui-stat [label]="'loans.leftLease' | transloco" [note]="'loans.withoutVat' | transloco">{{
                  l.rest | money
                }}</ui-stat>
                <ui-stat
                  [label]="'loans.installmentNet' | transloco"
                  [note]="'loans.leaseLeftOf' | transloco: { left: leaseLeft(l.left), months: l.months }"
                  >{{ l.installment | money }}</ui-stat
                >
                <ui-stat
                  [label]="'loans.buyout' | transloco"
                  [note]="'loans.endsOn' | transloco: { end: month(l.end) }"
                  >{{ l.buyout | money }}</ui-stat
                >
              </ui-stats>
              <p class="meta note">
                {{ 'loans.leasePaidBy' | transloco: { business: l.business } }}
              </p>
            </ui-card>
          }
        }
        <app-signs-card [of]="['bridge']" />
      } @else if (!loans.error()) {
        <ui-card><ui-skeleton [block]="260" /></ui-card>
      }
    </div>
  `,
  styles: `
    .name {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .name > div {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .tools {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .group {
      margin-top: 8px;
      font-size: var(--type-xl);
    }
    .note {
      margin-top: 12px;
    }
  `,
})
export class LoansPage {
  protected readonly views = LOAN_VIEWS;
  protected readonly several = computed(
    () => activeLoans(this.loans.hasValue() ? this.loans.value() : []) > 1,
  );
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly loans = get<LoanSummary[]>(() => ({ url: 'loans' }));
  protected readonly leases = get<BusinessLease[]>(() => ({ url: 'businesses/leases' }));
  protected readonly plain = (x: number) => money(x, { digits: 0 });
  protected readonly leaseLeft = leaseLeft;
  protected readonly month = month;
  protected readonly dayOf = day;
  protected readonly leaseLead = (l: BusinessLease) => [l.lessor, l.business].filter(Boolean).join(' · ');

  protected ending(left: number, end: string | null): string {
    if (!end) return '';
    return left ? tr('loans.endsOn', { end: month(end) }) : tr('loans.paidOffOn', { end: month(end) });
  }
}

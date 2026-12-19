import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText, get } from '../../core/api';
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
  Notice,
  PageHeader,
  PercentPipe,
  Pill,
  Skeleton,
  Stat,
  Stats,
  Tabs,
} from '../../ui';
import { LOAN_TABS } from '../../shell/nav';
import { type Lease, leaseLeft } from '../business/model';
import type { LoanSummary } from './model';
import { RemovedNotice, RemoveDialog } from '../removal/removal';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** A business's lease as the loans list shows it, beside the household's loans. */
interface BusinessLease extends Lease {
  businessId: number;
  business: string;
  owner: string;
}

@Component({
  selector: 'app-loans-page',
  imports: [
    TranslocoPipe,
    Stats,
    Button,
    Card,
    Empty,
    Icon,
    MoneyPipe,
    Notice,
    PageHeader,
    PercentPipe,
    Pill,
    RemovedNotice,
    RemoveDialog,
    RouterLink,
    Skeleton,
    Stat,
    Tabs,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header
        [heading]="'loans.heading' | transloco"
        [lead]="'loans.asOf' | transloco: { today: today }"
      >
        @if (canWrite()) {
          <a uiButton routerLink="/loans/new"><ui-icon name="plus" />{{ 'common.addLoan' | transloco }}</a>
        }
      </ui-page-header>
      @if (loans.value()?.length) {
        <ui-tabs [label]="'loans.heading' | transloco" [tabs]="tabs" />
      }

      <app-removed-notice kind="loan" (restored)="loans.reload()" />
      @if (loans.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (loans.hasValue()) {
        @for (l of loans.value(); track l.id) {
          <ui-card [heading]="l.name" [lead]="l.bank">
            <span class="tools" uiCardActions>
              @if (l.canChange) {
                <button
                  uiButton="icon"
                  type="button"
                  [title]="'loans.removeLoan' | transloco"
                  [attr.aria-label]="'loans.removeNamed' | transloco: { name: l.name }"
                  (click)="picked.set(l); removing.set(true)"
                >
                  <ui-icon name="trash" />
                </button>
              }
              <a uiButton="secondary" [small]="true" [routerLink]="['/loans', l.id]"
                >{{ 'loans.details' | transloco }}<ui-icon name="right"
              /></a>
            </span>
            <ui-stats>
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
              <ui-stat [label]="'loans.repaid' | transloco" [note]="ending(l)">{{
                1 - l.balance / l.amount | pct
              }}</ui-stat>
            </ui-stats>
          </ui-card>
        } @empty {
          @if (leases.error() || (leases.hasValue() && !leases.value().length)) {
            <ui-card>
              <ui-empty
                icon="home"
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
            <ui-card [heading]="l.name" [lead]="leaseLead(l)">
              <span class="tools" uiCardActions>
                <ui-pill>{{ 'loans.businessInline' | transloco }}</ui-pill>
                <a
                  uiButton="secondary"
                  [small]="true"
                  routerLink="/businesses"
                  [queryParams]="{ business: l.businessId }"
                  >{{ 'loans.details' | transloco }}<ui-icon name="right"
                /></a>
              </span>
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
      } @else if (!loans.error()) {
        <ui-card><ui-skeleton [block]="260" /></ui-card>
      }
      @if (picked(); as l) {
        <app-remove-dialog
          [thing]="{ kind: 'loan', id: l.id, name: l.name }"
          [(open)]="removing"
          (removed)="loans.reload()"
        />
      }
    </div>
  `,
  styles: `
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
  protected readonly errorText = errorText;
  protected readonly picked = signal<LoanSummary | null>(null);
  protected readonly removing = signal(false);
  protected readonly tabs = LOAN_TABS;
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly today = day(new Date().toISOString());
  protected readonly loans = get<LoanSummary[]>(() => ({ url: 'loans' }));
  protected readonly leases = get<BusinessLease[]>(() => ({ url: 'businesses/leases' }));
  protected readonly plain = (x: number) => money(x, { digits: 0 });
  protected readonly leaseLeft = leaseLeft;
  protected readonly month = month;
  protected readonly leaseLead = (l: BusinessLease) => [l.lessor, l.business].filter(Boolean).join(' · ');

  protected ending(l: LoanSummary): string {
    if (!l.end) return '';
    return l.leftCount
      ? tr('loans.endsOn', { end: month(l.end) })
      : tr('loans.paidOffOn', { end: month(l.end) });
  }
}

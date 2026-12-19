import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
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

/** A business's lease as the loans list shows it, beside the household's loans. */
interface BusinessLease extends Lease {
  businessId: number;
  business: string;
  owner: string;
}

@Component({
  selector: 'app-loans-page',
  imports: [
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
    RouterLink,
    Skeleton,
    Stat,
    Tabs,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header heading="Kredyty" [lead]="'Stan na ' + today">
        @if (canWrite()) {
          <a uiButton routerLink="/kredyty/nowy"><ui-icon name="plus" />Dodaj kredyt</a>
        }
      </ui-page-header>
      @if (loans.value()?.length) {
        <ui-tabs label="Kredyty" [tabs]="tabs" />
      }

      @if (loans.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (loans.hasValue()) {
        @for (l of loans.value(); track l.id) {
          <ui-card [heading]="l.name" [lead]="l.bank" [wash]="$first">
            <a uiCardActions uiButton="secondary" [small]="true" [routerLink]="['/kredyty', l.id]"
              >Szczegóły<ui-icon name="right"
            /></a>
            <ui-stats>
              <ui-stat label="Do spłaty" [note]="'z pożyczonych ' + plain(l.amount)">{{
                l.balance | money
              }}</ui-stat>
              <ui-stat label="Rata" [note]="l.leftCount ? 'następna' : 'ostatnia'">{{
                l.payment | money
              }}</ui-stat>
              <ui-stat label="Spłacono" [note]="ending(l)">{{ 1 - l.balance / l.amount | pct }}</ui-stat>
            </ui-stats>
          </ui-card>
        } @empty {
          @if (leases.error() || (leases.hasValue() && !leases.value().length)) {
            <ui-card>
              <ui-empty
                icon="home"
                heading="Zobacz, ile zostało do spłaty"
                [text]="
                  canWrite()
                    ? 'Wpisz kredyt z umowy. Pokażemy saldo, harmonogram rat i to, ile da nadpłata.'
                    : 'Nie ma jeszcze żadnego kredytu. Gdy się pojawi, będzie tu saldo i harmonogram rat.'
                "
              >
                @if (canWrite()) {
                  <a uiButton routerLink="/kredyty/nowy">Dodaj kredyt</a>
                }
              </ui-empty>
            </ui-card>
          }
        }
        @if (leases.hasValue() && leases.value().length) {
          <h2 class="group">Leasing firm</h2>
          @for (l of leases.value(); track l.id) {
            <ui-card [heading]="l.name" [lead]="leaseLead(l)">
              <span class="tools" uiCardActions>
                <ui-pill>firma</ui-pill>
                <a
                  uiButton="secondary"
                  [small]="true"
                  routerLink="/firmy"
                  [queryParams]="{ firma: l.businessId }"
                  >Szczegóły<ui-icon name="right"
                /></a>
              </span>
              <ui-stats>
                <ui-stat label="Zostało do spłaty" note="bez VAT">{{ l.rest | money }}</ui-stat>
                <ui-stat label="Rata bez VAT" [note]="leaseLeft(l.left) + ' z ' + l.months">{{
                  l.installment | money
                }}</ui-stat>
                <ui-stat label="Wykup" [note]="'koniec ' + month(l.end)">{{ l.buyout | money }}</ui-stat>
              </ui-stats>
              <p class="meta note">
                Leasing płaci firma {{ l.business }}, nie budżet domu. Nie wchodzi do sum domu.
              </p>
            </ui-card>
          }
        }
      } @else if (!loans.error()) {
        <ui-card><ui-skeleton [block]="260" /></ui-card>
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
    return l.leftCount ? `koniec ${month(l.end)}` : `spłacony ${month(l.end)}`;
  }
}

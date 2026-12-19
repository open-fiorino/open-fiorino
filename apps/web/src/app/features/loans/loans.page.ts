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
  Skeleton,
  Stat,
} from '../../ui';
import type { LoanSummary } from './model';

@Component({
  selector: 'app-loans-page',
  imports: [
    Button,
    Card,
    Empty,
    Icon,
    MoneyPipe,
    Notice,
    PageHeader,
    PercentPipe,
    RouterLink,
    Skeleton,
    Stat,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stack">
      <ui-page-header heading="Kredyty" [lead]="'Stan na ' + today">
        @if (canWrite()) {
          <a uiButton routerLink="/kredyty/nowy"><ui-icon name="plus" />Dodaj kredyt</a>
        }
      </ui-page-header>

      @if (loans.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (loans.hasValue()) {
        @for (l of loans.value(); track l.id) {
          <ui-card [heading]="l.name" [lead]="l.bank">
            <a uiCardActions uiButton="secondary" [small]="true" [routerLink]="['/kredyty', l.id]"
              >Szczegóły<ui-icon name="right"
            /></a>
            <div class="stats">
              <ui-stat label="Do spłaty" [note]="'z pożyczonych ' + plain(l.amount)">{{
                l.balance | money
              }}</ui-stat>
              <ui-stat label="Rata" [note]="l.leftCount ? 'następna' : 'ostatnia'">{{
                l.payment | money
              }}</ui-stat>
              <ui-stat label="Spłacono" [note]="ending(l)">{{ 1 - l.balance / l.amount | pct }}</ui-stat>
            </div>
          </ui-card>
        } @empty {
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
      } @else if (!loans.error()) {
        <ui-card><ui-skeleton [block]="260" /></ui-card>
      }
    </div>
  `,
  styles: `
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 16px 22px;
    }
  `,
})
export class LoansPage {
  protected readonly errorText = errorText;
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly today = day(new Date().toISOString());
  protected readonly loans = get<LoanSummary[]>(() => ({ url: 'loans' }));
  protected readonly plain = (x: number) => money(x, { digits: 0 });

  protected ending(l: LoanSummary): string {
    if (!l.end) return '';
    return l.leftCount ? `koniec ${month(l.end)}` : `spłacony ${month(l.end)}`;
  }
}

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { dayOfMonth, money, MoneyPipe } from '../../ui';
import { type CalendarEvent, EVENT_WORDS, signed } from './model';
import { tr } from '../../core/i18n';

/** The payments and incomes of one day: shape, word, name, where from and the signed amount. */
@Component({
  selector: 'app-event-list',
  imports: [MoneyPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul>
      @for (e of events(); track $index) {
        <li class="whole">
          <span class="mark {{ e.kind }}" aria-hidden="true"></span>
          <span class="grow">
            @if (e.kind === 'loan') {
              <a class="open" [routerLink]="['/loans', e.loanId]"
                ><strong class="name">{{ e.name }}</strong></a
              >
            } @else {
              <a class="open" routerLink="/bills/regular" [queryParams]="{ bill: e.billId }"
                ><strong class="name">{{ e.name }}</strong></a
              >
            }
            <span class="meta"> · {{ words[e.kind] }}</span>
            @if (meta(e); as m) {
              <span class="meta sub">{{ m }}</span>
            }
          </span>
          <strong class="num amount" [class.up]="e.kind === 'income'">{{ signed(e) | money: 'sign' }}</strong>
        </li>
      }
    </ul>
  `,
  styles: `
    ul {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: baseline;
      gap: 12px;
    }
    .mark {
      position: relative;
      top: 1px;
      display: inline-block;
      flex: none;
      width: 12px;
      height: 12px;
      border-radius: var(--round);
      background: var(--accent);
    }
    .mark.price {
      width: 10px;
      height: 10px;
      margin: 1px;
      border-radius: 1px;
      background: var(--err);
      transform: rotate(45deg);
    }
    .mark.income {
      width: 13px;
      border-radius: 0;
      background: var(--ok);
      clip-path: polygon(50% 0, 100% 100%, 0 100%);
    }
    .grow {
      flex: 1 1 auto;
      min-width: 0;
    }
    .name {
      overflow-wrap: anywhere;
    }
    .sub {
      display: block;
      font-size: var(--type-m);
    }
    .amount {
      white-space: nowrap;
    }
  `,
})
export class EventList {
  readonly events = input.required<CalendarEvent[]>();
  /** Says the day of each one, when they are of many days. */
  readonly dated = input(false);
  protected readonly words = EVENT_WORDS;
  protected readonly signed = signed;

  protected meta(e: CalendarEvent): string {
    const parts = [
      this.dated() ? dayOfMonth(e.date) : '',
      e.account
        ? `${e.kind === 'income' ? tr('bills.toAccount') : tr('bills.fromAccount')} ${e.account}`
        : '',
    ];
    if (e.previous !== null) parts.push(tr('bills.previousPrice', { previous: money(e.previous) }));
    if (e.estimated) parts.push(tr('bills.estimatedAmount'));
    if (e.kind === 'loan' && e.principal !== null && e.interest !== null)
      parts.push(
        tr('bills.installmentParts', { principal: money(e.principal), interest: money(e.interest) }),
      );
    return parts.filter(Boolean).join(', ');
  }
}

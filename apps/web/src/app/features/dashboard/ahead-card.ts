import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { Card, dayOfMonth, shortMonth } from '../../ui';
import { type Dashboard, whole } from './model';

/** The next payments and what they take before money comes. */
@Component({
  selector: 'app-ahead-card',
  imports: [Card, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'dashboard.ahead' | transloco" data-testid="ahead">
      @if (sum()) {
        <span uiCardActions class="meta num">{{ sum() }}</span>
      }
      <ul class="rows">
        @for (p of ahead().next; track $index) {
          <li class="whole">
            <span class="day" aria-hidden="true"
              >{{ +p.date.slice(8) }}<small>{{ shortMonth(p.date) }}</small></span
            >
            <a class="open" [routerLink]="!bills() && p.loanId !== null ? ['/loans', p.loanId] : '/bills'"
              ><span class="visually-hidden">{{ dayOfMonth(p.date) }}, </span>{{ p.name }}</a
            >
            <span class="num"
              >{{ p.estimated ? ('dashboard.about' | transloco) : '' }}{{ whole(p.amount) }}</span
            >
          </li>
        }
      </ul>
    </ui-card>
  `,
  styles: `
    ui-card {
      gap: 8px;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 0;
      border-top: 1px solid var(--line);
    }
    li:first-child {
      border-top: 0;
    }
    .day {
      display: grid;
      flex: none;
      place-content: center;
      justify-items: center;
      width: 44px;
      height: 44px;
      border-radius: var(--radius-s);
      background: var(--sunk);
      font-weight: 500;
      line-height: 1.1;
    }
    small {
      color: var(--text-2);
      font-size: var(--type-xs);
      font-weight: 400;
    }
    .open.open {
      flex: 1;
      min-width: 0;
      overflow-wrap: anywhere;
      font-weight: 500;
    }
    li > .num {
      font-weight: 500;
      white-space: nowrap;
    }
  `,
})
export class AheadCard {
  readonly ahead = input.required<Dashboard['ahead']>();
  /** Without Payments the card holds only installments, each leading to its loan. */
  readonly bills = input(true);
  protected readonly sum = computed(() => {
    const { income, amount } = this.ahead();
    if (!amount) return '';
    return income
      ? tr('dashboard.beforeIncome', { date: dayOfMonth(income), amount: whole(amount) })
      : tr('dashboard.beforeEnd', { amount: whole(amount) });
  });
  protected readonly whole = whole;
  protected readonly shortMonth = shortMonth;
  protected readonly dayOfMonth = dayOfMonth;
}

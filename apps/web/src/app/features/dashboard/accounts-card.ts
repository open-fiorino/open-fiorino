import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { BigNumber, Button, Card, Icon, MoneyPipe } from '../../ui';
import { accountsCard, type Dashboard } from './model';

/** The main card of a home without a budget: how much is on its accounts together, and each of them. */
@Component({
  selector: 'app-accounts-card',
  imports: [BigNumber, Button, Card, Icon, MoneyPipe, RouterLink, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = card();
    <ui-card data-pillar="saving" data-testid="budget">
      <ui-big-number
        [label]="'dashboard.onAccounts' | transloco"
        [amount]="c.amount"
        [pill]="c.pill"
        [note]="c.note"
        [corner]="true"
        [titled]="true"
        data-testid="accounts-sum"
      />
      @if (c.shown.length) {
        <ul class="rows" [attr.aria-label]="'dashboard.accountsList' | transloco">
          @for (a of c.shown; track a.id) {
            <li class="whole" [attr.data-account]="a.id">
              <a class="open" [routerLink]="['/accounts', a.id]">{{ a.name }}</a>
              <span class="num">{{ a.balance | money: '' : a.currency }}</span>
            </li>
          }
        </ul>
      }
      @if (c.more) {
        <a class="more" uiButton="link" routerLink="/accounts"
          >{{ 'common.all' | transloco }}<ui-icon name="arrow"
        /></a>
      }
    </ui-card>
  `,
  styles: `
    ui-card {
      gap: 14px;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 0;
      border-top: 1px solid var(--line);
    }
    li:first-child {
      border-top: 0;
    }
    .open.open {
      overflow: hidden;
      font-weight: 500;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .num {
      flex: none;
      white-space: nowrap;
    }
    .more {
      align-self: flex-start;
    }
  `,
})
export class AccountsCard {
  readonly data = input.required<Dashboard>();
  protected readonly card = computed(() => accountsCard(this.data()));
}

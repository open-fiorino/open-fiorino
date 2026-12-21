import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { Card, inMonthNamed, money, Spark } from '../../ui';
import { type Change, whole } from './model';

const PILLARS = { accounts: 'saving', investments: 'investing', loans: 'debts' } as const;

/** What the home has and owes: the amount of today, how the year went and what this month changed. */
@Component({
  selector: 'app-changes-card',
  imports: [Card, RouterLink, Spark, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="heading()" data-testid="changes">
      <ul class="rows">
        @for (c of changes(); track c.id) {
          <li class="whole" [attr.data-pillar]="pillars[c.id]" [attr.data-testid]="c.id">
            <span class="name">
              <a class="open" [routerLink]="c.link">{{ c.name }}</a>
              <span class="meta">{{ c.note }}</span>
            </span>
            <ui-spark [values]="c.line" />
            <span class="sum">
              <strong class="num">{{ whole(c.amount) }}</strong>
              @if (c.change !== null) {
                <span class="num" [class.up]="c.good" [class.down]="!c.good"
                  >{{ signed(c.change)
                  }}<span class="visually-hidden"> {{ 'dashboard.thisMonth' | transloco }}</span></span
                >
              }
            </span>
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
      padding: 11px 0;
      border-top: 1px solid var(--line);
    }
    li:first-child {
      border-top: 0;
    }
    .name {
      display: flex;
      flex: 1;
      flex-direction: column;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .open.open {
      font-weight: 500;
    }
    ui-spark {
      flex: none;
    }
    .sum {
      display: flex;
      flex: none;
      flex-direction: column;
      align-items: flex-end;
      min-width: 92px;
      white-space: nowrap;
      font-size: var(--type-s);
    }
    .sum strong {
      font-size: var(--type-l);
      font-weight: 500;
      line-height: 1.35;
    }
    @media (min-width: 961px) {
      ul {
        display: grid;
        grid-auto-columns: minmax(0, 1fr);
        grid-auto-flow: column;
      }
      ul > li.whole.whole {
        padding: 0 28px;
        border-top: 0;
        border-left: 1px solid var(--line);
      }
      ul > li.whole.whole:first-child {
        padding-left: 0;
        border-left: 0;
      }
      ul > li.whole.whole:last-child {
        padding-right: 0;
      }
    }
  `,
})
export class ChangesCard {
  readonly changes = input.required<Change[]>();
  readonly month = input.required<string>();
  protected readonly heading = computed(() =>
    tr('dashboard.changesIn', { month: inMonthNamed(Number(this.month().slice(5, 7)) - 1) }),
  );
  protected readonly pillars = PILLARS;
  protected readonly whole = whole;
  protected readonly signed = (x: number) => money(Math.round(x), { digits: 0, sign: true });
}

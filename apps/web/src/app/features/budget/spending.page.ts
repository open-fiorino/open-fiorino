import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  SortHead,
  Sort,
  Button,
  Card,
  daysIn,
  Empty,
  envelopeColor,
  Icon,
  longMonth,
  money,
  MoneyPipe,
  percent,
  plural,
  Ring,
  Table,
} from '../../ui';
import { type GroupRow, inMonth, ring } from './model';
import { BudgetStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Where the money went: envelopes in their colours, each with its shops inside, then the biggest shops of all. */
@Component({
  selector: 'app-spending-page',
  imports: [TranslocoPipe, Button, Card, Empty, Icon, MoneyPipe, Ring, RouterLink, SortHead, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (store.b(); as b) {
      @if (b.expenses > 0) {
        <ui-card [heading]="title()" [lead]="lead()">
          <div class="parts">
            <ui-ring [slices]="slices()" [label]="'budget.ringLabel' | transloco" [(picked)]="picked">
              <strong class="num">{{ whole(chosen()?.amount ?? b.expenses) }}</strong>
              <span class="meta">{{ chosen()?.name ?? ('budget.total' | transloco) }}</span>
            </ui-ring>
            <ul class="groups rows">
              @for (g of b.groups; track g.id) {
                <li>
                  <button
                    type="button"
                    [attr.aria-expanded]="picked() === g.id"
                    (click)="picked.set(picked() === g.id ? null : g.id)"
                  >
                    <span class="dot" [style.background]="color(g.color)"></span>
                    <span class="name"
                      >{{ g.name }}
                      @if (difference(g); as text) {
                        <span class="meta">{{ text }}</span>
                      }
                    </span>
                    <span class="num meta">{{ part(g.share) }}</span>
                    <strong class="num">{{ g.amount | money }}</strong>
                  </button>
                  @if (picked() === g.id) {
                    @if (g.id === 'personal') {
                      <p class="meta inside">{{ 'budget.personalExplained' | transloco }}</p>
                    } @else {
                      <ul class="inside">
                        @for (s of g.shops.slice(0, SHOWN); track s.name) {
                          <li>
                            <a
                              routerLink="/transactions"
                              [queryParams]="{ q: s.name, from: from(), to: to() }"
                              >{{ s.name }}</a
                            >
                            <span class="num meta">{{ part(s.amount / b.expenses) }}</span>
                            <span class="num">{{ s.amount | money }}</span>
                          </li>
                        }
                        @if (g.shops.length > SHOWN) {
                          <li>
                            <span>{{ 'ui.andMore' | transloco: { count: g.shops.length - SHOWN } }}</span>
                            <span></span>
                            <span class="num">{{ restOf(g) | money }}</span>
                          </li>
                        }
                      </ul>
                      @if (g.id === 'none' || g.envelopeId) {
                        <a
                          class="to"
                          uiButton="secondary"
                          [small]="true"
                          routerLink="/envelopes"
                          [queryParams]="link(g)"
                          >{{
                            g.id === 'none'
                              ? ('budget.assignShops' | transloco)
                              : ('budget.openEnvelope' | transloco)
                          }}</a
                        >
                      }
                    }
                  }
                </li>
              }
            </ul>
          </div>
        </ui-card>
        @if (b.jars) {
          <ui-card>
            <p class="jars">
              <ui-icon name="jar" />
              <span>{{ 'budget.toJars' | transloco }}</span>
              <strong class="num">{{ b.jars | money }}</strong>
            </p>
          </ui-card>
        }
        @if (b.payees.length) {
          <ui-card [heading]="'budget.whereMost' | transloco">
            <ui-table class="compact clickable">
              <table>
                <thead>
                  <tr>
                    <th scope="col" [uiSort]="payeeSort" key="name">{{ 'budget.payee' | transloco }}</th>
                    <th scope="col" class="right" [uiSort]="payeeSort" key="count">
                      {{ 'common.transactions' | transloco }}
                    </th>
                    <th scope="col" class="right" [uiSort]="payeeSort" key="amount">
                      {{ 'budget.totalLabel' | transloco }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of payeeSort.rows(b.payees); track p.name) {
                    <tr>
                      <th scope="row" class="lead">
                        <a
                          class="open"
                          routerLink="/transactions"
                          [queryParams]="{ q: p.name, from: from(), to: to() }"
                          >{{ p.name }}</a
                        >
                        <span class="sub phone-only">{{ times(p.count) }}</span>
                      </th>
                      <td class="right" [attr.data-label]="'common.transactions' | transloco">
                        {{ p.count }}
                      </td>
                      <td class="right key nowrap">
                        <strong>{{ p.amount | money }}</strong>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </ui-table>
          </ui-card>
        }
      } @else {
        <ui-card
          ><ui-empty
            small
            scene="noSpending"
            [heading]="'budget.noSpending' | transloco: { month: longMonth(b.month) }"
        /></ui-card>
      }
    }
  `,
  styles: `
    .parts {
      display: grid;
      grid-template-columns: 240px minmax(0, 1fr);
      gap: 28px;
      align-items: start;
    }
    ui-ring {
      margin: 0 auto;
    }
    ui-ring strong {
      font-size: var(--type-xl);
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .groups > li + li {
      border-top: 1px solid var(--line);
    }
    .groups > li > button {
      display: grid;
      grid-template-columns: 12px minmax(0, 1fr) minmax(48px, auto) minmax(104px, auto);
      gap: 12px;
      align-items: center;
      width: 100%;
      min-height: 48px;
      padding: 8px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      text-align: left;
    }
    .groups > li > button:hover,
    .groups button[aria-expanded='true'] {
      background: var(--bg);
    }
    .name {
      display: flex;
      flex-direction: column;
      overflow-wrap: anywhere;
    }
    .num {
      text-align: right;
      white-space: nowrap;
    }
    .dot {
      width: 10px;
      height: 10px;
      border-radius: var(--round);
    }
    .inside {
      margin: 0;
      padding: 2px 8px 10px 32px;
    }
    .inside li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(48px, auto) minmax(104px, auto);
      gap: 12px;
      padding: 5px 0;
      overflow-wrap: anywhere;
    }
    .to {
      margin: 0 0 14px 32px;
    }
    /* A pointed row keeps the room of its padding around the words, outside the lines of the card. */
    .groups {
      --row-out: 12px;
      container-type: inline-size;
      margin-inline: -8px;
    }
    /* Text twice as large: the share goes under the name. */
    @container (max-width: 14rem) {
      .groups > li > button {
        grid-template-columns: 12px minmax(0, 1fr);
      }
      .groups > li > button .num {
        grid-column: 2;
        justify-self: start;
      }
      .inside li {
        grid-template-columns: minmax(0, 1fr);
      }
      .inside .num {
        justify-self: start;
      }
    }
    .jars {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
    }
    .jars ui-icon {
      color: var(--jar);
    }
    .jars strong {
      margin-left: auto;
      font-size: var(--type-l);
    }
    @media (max-width: 760px) {
      .parts {
        grid-template-columns: minmax(0, 1fr);
      }
      .groups > li > button {
        grid-template-columns: 12px minmax(0, 1fr) 40px auto;
        gap: 8px;
      }
      .inside li {
        grid-template-columns: minmax(0, 1fr) 40px auto;
        gap: 8px;
      }
    }
  `,
})
export class SpendingPage {
  protected readonly payeeSort = new Sort('-amount');
  protected readonly store = inject(BudgetStore);
  protected readonly longMonth = longMonth;
  protected readonly whole = (x: number) => money(x, { digits: 0 });
  protected readonly times = (n: number) => plural(n, 'common.transactionCount');
  protected readonly from = computed(() => `${this.store.b()!.month}-01`);
  protected readonly to = computed(() => {
    const m = this.store.b()!.month;
    return `${m}-${daysIn(m)}`;
  });
  /** Shops listed in an open row; the rest is one line. */
  protected readonly SHOWN = 8;
  protected readonly picked = signal<string | null>(null);
  protected readonly chosen = computed(() => {
    const [key, b] = [this.picked(), this.store.b()!];
    const slice = this.slices().find((s) => s.key === key);
    return (
      b.groups.find((g) => g.id === key) ?? (slice && { name: slice.name, amount: slice.share * b.expenses })
    );
  });
  protected readonly slices = computed(() => ring(this.store.b()!.groups));
  protected readonly title = computed(() =>
    tr('budget.whereWent', { month: inMonth(this.store.b()!.month) }),
  );
  protected readonly color = envelopeColor;
  /** The change worth a sentence: the envelope that grew the most against its usual. */
  protected readonly lead = computed(() => {
    const grown = this.store
      .b()!
      .groups.filter((g) => g.usual)
      .sort((a, b) => b.amount - b.usual! - (a.amount - a.usual!))[0];
    if (!grown || grown.amount - grown.usual! < 1) return '';
    return tr('budget.grewMost', { name: grown.name, amount: this.whole(grown.amount - grown.usual!) });
  });

  protected part(share: number) {
    return share > 0 && share < 0.01 ? tr('budget.belowOne') : percent(share, { digits: 0 });
  }
  protected difference(g: GroupRow) {
    if (g.usual === null) return '';
    const more = g.amount - g.usual;
    if (Math.abs(more) < 1) return tr('budget.asUsual');
    return tr(more > 0 ? 'budget.moreThanUsual' : 'budget.lessThanUsual', {
      amount: this.whole(Math.abs(more)),
    });
  }
  protected restOf(g: GroupRow) {
    return g.shops.slice(this.SHOWN).reduce((s, x) => s + Math.round(x.amount * 100), 0) / 100;
  }
  protected link(g: GroupRow) {
    const month = this.store.b()!.month;
    return g.id === 'none' ? { month, loose: 1 } : { month, envelope: g.envelopeId };
  }
}

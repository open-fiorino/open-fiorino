import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Card, Donut, Empty, longMonth, money, MoneyPipe, percent, plural, Table } from '../../ui';
import { type CategoryRow, daysIn, top } from './model';
import { BudgetStore } from './store';

/** Where the money went: categories against their usual amount, then shops. Each row opens its transactions. */
@Component({
  selector: 'app-spending-page',
  imports: [Card, Donut, Empty, MoneyPipe, RouterLink, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    @if (store.b(); as b) {
      @if (b.expenses > 0) {
        <ui-card heading="Kategorie" [lead]="lead()" [wash]="true">
          <div class="parts">
            <ui-donut [slices]="slices()">
              <strong>{{ whole(b.expenses) }}</strong>
              <span class="meta">razem</span>
            </ui-donut>
            <ui-table class="compact clickable">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Kategoria</th>
                    <th scope="col" class="right">Wydane</th>
                    <th scope="col" class="right">Udział</th>
                    <th scope="col" class="right">Zwykle</th>
                    <th scope="col" class="right">Różnica</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of b.categories; track c.id) {
                    <tr>
                      <th scope="row" class="lead">
                        <a class="open" routerLink="/transakcje" [queryParams]="link(c)">{{ c.name }}</a>
                      </th>
                      <td class="right key nowrap">
                        <strong>{{ c.amount | money }}</strong>
                        @if (c.usual !== null) {
                          <span class="sub phone-only">zwykle {{ whole(c.usual) }}</span>
                        }
                      </td>
                      <td class="right nowrap" data-label="Udział">{{ part(c, b.expenses) }}</td>
                      <td class="right nowrap" data-label="Zwykle">{{ c.usual | money }}</td>
                      <td class="right nowrap" data-label="Różnica">{{ difference(c) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </ui-table>
          </div>
        </ui-card>
        @if (b.payees.length) {
          <ui-card heading="Gdzie najwięcej" lead="Sklepy i odbiorcy przelewów.">
            <ui-table class="compact clickable">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Odbiorca</th>
                    <th scope="col" class="right">Transakcje</th>
                    <th scope="col" class="right">Razem</th>
                  </tr>
                </thead>
                <tbody>
                  @for (p of b.payees; track p.name) {
                    <tr>
                      <th scope="row" class="lead">
                        <a
                          class="open"
                          routerLink="/transakcje"
                          [queryParams]="{ q: p.name, from: from(), to: to() }"
                          >{{ p.name }}</a
                        >
                        <span class="sub phone-only">{{ times(p.count) }}</span>
                      </th>
                      <td class="right" data-label="Transakcje">{{ p.count }}</td>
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
        <ui-card><ui-empty icon="receipt" [heading]="'Brak wydatków: ' + longMonth(b.month)" /></ui-card>
      }
    }
  `,
  styles: `
    .parts {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: center;
      gap: 24px 40px;
    }
    .parts ui-table {
      flex: 1 1 420px;
    }
    .parts strong {
      font-size: inherit;
    }
    ui-donut strong {
      font-size: var(--type-l);
    }
    @media (max-width: 760px) {
      .parts ui-table {
        flex-basis: 100%;
      }
    }
  `,
})
export class SpendingPage {
  protected readonly store = inject(BudgetStore);
  protected readonly longMonth = longMonth;
  protected readonly whole = (x: number) => money(x, { digits: 0 });
  protected readonly times = (n: number) => plural(n, 'transakcja', 'transakcje', 'transakcji');
  protected readonly from = computed(() => `${this.store.b()!.month}-01`);
  protected readonly to = computed(() => {
    const m = this.store.b()!.month;
    return `${m}-${daysIn(m)}`;
  });
  protected readonly slices = computed(() => {
    const b = this.store.b()!;
    return top(b.categories, 3).map((c) => ({ name: c.name, share: c.value / b.expenses }));
  });
  /** The change worth a sentence: the category that grew the most against its usual. */
  protected readonly lead = computed(() => {
    const grown = this.store
      .b()!
      .categories.filter((c) => c.usual)
      .sort((a, b) => b.amount - b.usual! - (a.amount - a.usual!))[0];
    if (!grown || grown.amount - grown.usual! < 1) return '';
    return `Najbardziej ponad zwykłą kwotę: ${grown.name}, o ${this.whole(grown.amount - grown.usual!)}`;
  });

  protected part(c: CategoryRow, all: number) {
    const share = c.amount / all;
    return share > 0 && share < 0.01 ? 'poniżej 1%' : percent(share, { digits: 0 });
  }
  protected difference(c: CategoryRow) {
    if (c.usual === null) return '–';
    const share = c.usual > 0 ? ` (${percent(c.amount / c.usual - 1, { sign: true, digits: 0 })})` : '';
    return money(c.amount - c.usual, { sign: true, digits: 0 }) + share;
  }
  protected link(c: CategoryRow) {
    return { category: c.id ?? 'none', kind: 'expense', from: this.from(), to: this.to() };
  }
}

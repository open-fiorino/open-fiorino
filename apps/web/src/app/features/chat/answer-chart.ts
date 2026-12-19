import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SortHead, Sort, BarChart, Details, Legend, type LegendItem, money, percent, Table } from '../../ui';
import { type Chart, type ChartRow, chartBars, chartTable } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Month sums under an answer: bars per month, the year before beside them, and the same in a table. */
@Component({
  selector: 'app-answer-chart',
  imports: [TranslocoPipe, BarChart, Details, Legend, SortHead, Table],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let c = chart();
    <figure>
      <figcaption>{{ c.title }}</figcaption>
      <ui-bar-chart
        [label]="label()"
        [bars]="bars()"
        [height]="180"
        [valueName]="c.series[0].name"
        [previousName]="c.series[1]?.name ?? ''"
      />
      <ui-legend [items]="legend()" />
    </figure>
    <ui-details [label]="'chat.monthTable' | transloco">
      <ui-table class="compact">
        <table>
          <caption class="visually-hidden">
            {{
              c.title
            }}
          </caption>
          <thead>
            <tr>
              <th scope="col" [uiSort]="sort" key="month">{{ 'common.month' | transloco }}</th>
              @for (s of c.series; track s.name) {
                <th scope="col" class="right" [uiSort]="sort" [key]="'values.' + $index">{{ s.name }}</th>
              }
              @if (c.series.length > 1) {
                <th scope="col" class="right" [uiSort]="sort" key="diff">
                  {{ 'chat.difference' | transloco }}
                </th>
              }
            </tr>
          </thead>
          <tbody>
            @for (r of sort.rows(table().rows, { month: place }); track r.month) {
              <tr>
                <th scope="row" class="lead">
                  {{ r.month }}
                  @if (c.series.length > 1) {
                    <span class="sub phone-only"
                      >{{ c.series[1].name }}: {{ zl(r.values[1]) }} · {{ diff(r.diff) }}</span
                    >
                  }
                </th>
                @for (v of r.values; track $index) {
                  <td class="right" [class.key]="$first" [attr.data-label]="c.series[$index].name">
                    {{ zl(v) }}
                  </td>
                }
                @if (c.series.length > 1) {
                  <td class="right" [attr.data-label]="'chat.difference' | transloco">{{ diff(r.diff) }}</td>
                }
              </tr>
            }
            @let t = table().total;
            <tr class="total">
              <th scope="row" class="lead">
                {{ t.month }}
                @if (c.series.length > 1) {
                  <span class="sub phone-only"
                    >{{ c.series[1].name }}: {{ zl(t.values[1]) }} · {{ diff(t.diff) }}</span
                  >
                }
              </th>
              @for (v of t.values; track $index) {
                <td class="right" [class.key]="$first" [attr.data-label]="c.series[$index].name">
                  {{ zl(v) }}
                </td>
              }
              @if (c.series.length > 1) {
                <td class="right" [attr.data-label]="'chat.difference' | transloco">
                  {{ diff(t.diff) }}
                  @if (t.change !== null) {
                    ({{ change(t.change) }})
                  }
                </td>
              }
            </tr>
          </tbody>
        </table>
      </ui-table>
    </ui-details>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 8px;
      min-width: 0;
      padding-top: 12px;
      border-top: 1px solid var(--line);
    }
    figure {
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
      margin: 0;
    }
    figcaption {
      color: var(--text-2);
      font-size: var(--type-m);
      font-weight: 500;
    }
    td {
      white-space: nowrap;
    }
    .total > * {
      font-weight: 500;
    }
  `,
})
export class AnswerChart {
  protected readonly sort = new Sort('month');
  readonly chart = input.required<Chart>();

  protected readonly bars = computed(() => chartBars(this.chart()));
  protected readonly table = computed(() => chartTable(this.chart()));
  protected readonly label = computed(() => {
    const c = this.chart();
    return `${c.title}, ${c.series.map((s) => s.name).join(tr('chat.versus'))}`;
  });
  protected readonly legend = computed(() => {
    const c = this.chart();
    const items: LegendItem[] = [{ kind: 'bar', label: c.series[0].name }];
    if (c.series[1]) items.push({ kind: 'muted', label: c.series[1].name });
    if (this.bars().some((b) => b.pending)) items.push({ kind: 'hatched', label: tr('chat.inProgress') });
    return items;
  });

  /** Months sort by their place in time, not by name. */
  protected readonly place = (r: ChartRow) => this.table().rows.indexOf(r);

  protected zl(x: number | null) {
    return x === null ? '—' : money(x);
  }
  protected diff(x: number | null) {
    return x === null ? '—' : money(x, { sign: true });
  }
  protected change(x: number) {
    return percent(x, { sign: true, digits: 0 });
  }
}

import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { errorText, get, latest } from '../../core/api';
import { tr } from '../../core/i18n';
import {
  Card,
  Check,
  DayPipe,
  day,
  Details,
  Notice,
  percent,
  PercentPipe,
  Stat,
  Stats,
  Table,
  TimeChart,
} from '../../ui';
import { belowPeak, type Fall, falls, riseBack } from './falls';
import { lasting, type Series } from './model';
import { growthLine } from './returns';
import { InvestmentsStore } from './store';

/** Rows of the table, the deepest first; smaller falls than `SMALL` are everyday moves. */
const ROWS = 5;
const SMALL = 0.01;

/** How deep the portfolio fell from its highest point, how long that lasted and where it stands now. */
@Component({
  selector: 'app-falls-card',
  imports: [Card, Check, DayPipe, Details, Notice, PercentPipe, Stat, Stats, Table, TimeChart, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'investments.deepestFall' | transloco" [lead]="lead()" data-testid="falls">
      @if (realSeries.error(); as e) {
        <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
      }
      @if (deepest(); as f) {
        <ui-stats>
          <ui-stat
            [label]="'investments.fallDepth' | transloco"
            [note]="'investments.fallBottom' | transloco: { day: (f.bottom | day) }"
            tone="down"
            >{{ -f.depth | pct }}</ui-stat
          >
          <ui-stat [label]="'investments.fallLasted' | transloco" [note]="ending()">{{ length(f) }}</ui-stat>
          <ui-stat [label]="'investments.belowPeakToday' | transloco" [note]="today()">{{
            now() ? (now() | pct) : ('investments.atPeak' | transloco)
          }}</ui-stat>
        </ui-stats>
        <ui-time-chart
          [label]="'investments.belowPeakChart' | transloco"
          [name]="'investments.belowPeakWord' | transloco"
          [dates]="s().dates"
          [values]="below()"
          [format]="format"
          [axis]="axis"
          [height]="220"
        />
        <ui-table class="compact">
          <table>
            <caption class="visually-hidden">
              {{
                'investments.deepestFalls' | transloco
              }}
            </caption>
            <thead>
              <tr>
                <th scope="col">{{ 'investments.fallPeak' | transloco }}</th>
                <th scope="col" class="right">{{ 'investments.fallDepth' | transloco }}</th>
                <th scope="col" class="right">{{ 'investments.fallLowest' | transloco }}</th>
                <th scope="col" class="right">{{ 'investments.fallBack' | transloco }}</th>
                <th scope="col" class="right">{{ 'investments.fallLasted' | transloco }}</th>
              </tr>
            </thead>
            <tbody>
              @for (f of rows(); track f.peak) {
                <tr>
                  <th scope="row" class="lead">
                    {{ f.peak | day
                    }}<span class="sub phone-only">{{
                      f.back
                        ? ('investments.fallBackOn' | transloco: { day: (f.back | day) })
                        : ('investments.fallBackNever' | transloco)
                    }}</span>
                  </th>
                  <td class="right key">
                    <strong class="down">{{ -f.depth | pct }}</strong>
                  </td>
                  <td class="right" [attr.data-label]="'investments.fallLowest' | transloco">
                    {{ f.bottom | day }}
                  </td>
                  <td class="right" [attr.data-label]="'investments.fallBack' | transloco">
                    {{ f.back ? (f.back | day) : ('investments.notYet' | transloco) }}
                  </td>
                  <td class="right" [attr.data-label]="'investments.fallLasted' | transloco">
                    {{ length(f) }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
      }
      @if (s().estimated.length) {
        <p class="meta">
          {{ 'investments.estimatedPrices' | transloco: { names: s().estimated.join(', ') } }}
        </p>
      }
      @if (stated()) {
        <p class="meta">{{ 'investments.fallsWithoutStated' | transloco }}</p>
      }
      @if (canBeReal()) {
        <ui-check [label]="'investments.afterInflation' | transloco" [(checked)]="real" />
      }
      <ui-details [label]="'common.howWeCount' | transloco">
        <p>{{ 'investments.fallsExplained' | transloco }}</p>
        <p>{{ 'investments.fallsRiseExplained' | transloco }}</p>
      </ui-details>
    </ui-card>
  `,
})
export class FallsCard {
  private readonly store = inject(InvestmentsStore);
  /** The series of the screen, without inflation. */
  readonly series = input.required<Series>();
  protected readonly errorText = errorText;
  protected readonly format = (x: number) => percent(x);
  protected readonly axis = (x: number) => percent(x, { digits: 0 });

  protected readonly real = signal(false);
  protected readonly canBeReal = computed(
    () => !!this.store.p()?.inflation && this.series().currency === 'PLN',
  );
  protected readonly realSeries = get<Series>(() => {
    this.store.version();
    if (!this.real() || !this.canBeReal()) return undefined;
    const query = {
      account: this.store.account(),
      type: this.store.type(),
      money: this.store.money(),
      real: 1,
    };
    return { url: 'investments/series', query };
  });
  private readonly afterInflation = latest(this.realSeries);
  protected readonly s = computed(
    () => (this.real() && this.canBeReal() && this.afterInflation()) || this.series(),
  );

  private readonly line = computed(() => growthLine(this.s()));
  protected readonly below = computed(() => belowPeak(this.line()));
  protected readonly now = computed(() => this.below().at(-1) ?? 0);
  protected readonly rows = computed(() => {
    const all = falls(this.s().dates, this.line()).toSorted((a, b) => b.depth - a.depth);
    return all.filter((f, i) => !i || f.depth >= SMALL).slice(0, ROWS);
  });
  protected readonly deepest = computed(() => this.rows()[0]);
  /** Accounts known by a stated value alone have no line of returns. */
  protected readonly stated = computed(() => this.s().stated.some((x) => x > 0));

  protected readonly lead = computed(() => {
    const f = this.deepest();
    if (!f) return tr('investments.neverFell');
    return tr(this.s().real ? 'investments.fallsLeadReal' : 'investments.fallsLead');
  });
  protected readonly length = (f: Fall) => lasting(f.peak, f.back ?? this.s().dates.at(-1)!);
  protected readonly ending = computed(() => {
    const f = this.deepest()!;
    return f.back
      ? tr('investments.fallFromTo', { from: day(f.peak), to: day(f.back) })
      : tr('investments.fallNotBack', { from: day(f.peak) });
  });
  protected readonly today = computed(() =>
    this.now() ? tr('investments.riseNeeded', { rise: percent(riseBack(-this.now()), { sign: true }) }) : '',
  );
}

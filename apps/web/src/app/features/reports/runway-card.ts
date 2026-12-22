import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';
import { Card, Details, Field, Meter, money, percent, span, Stat, Stats, UiInput, UiNumber } from '../../ui';
import { runway } from './runway';

/** Taken out a year, in percent: the common rule, shown as an assumption. */
const USUAL_RATE = 4;
const LONG_YEARS = 100;

/** How long the home could live on what it has, and how far it is to living on it for good (FIRE). */
@Component({
  selector: 'app-runway-card',
  imports: [Card, Details, Field, FormsModule, Meter, Stat, Stats, TranslocoPipe, UiInput, UiNumber],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card
      [heading]="'reports.runway' | transloco"
      [lead]="'reports.runwayLead' | transloco"
      data-testid="runway"
    >
      @if (result(); as x) {
        <ui-stats>
          <ui-stat
            [label]="'reports.runwayLasts' | transloco"
            [note]="'reports.runwayHave' | transloco: { have: whole(have()) }"
            >{{ lasts() }}</ui-stat
          >
          <ui-stat
            [label]="'reports.fireAmount' | transloco"
            [note]="'reports.fireNote' | transloco: { rate: share(rate()! / 100) }"
            >{{ whole(x.fire) }}</ui-stat
          >
          <ui-stat [label]="'reports.firePart' | transloco" [note]="'reports.firePartNote' | transloco">{{
            share(x.part)
          }}</ui-stat>
        </ui-stats>
        <ui-meter [parts]="[{ share: x.part > 1 ? 1 : x.part }]" />
      }
      <p class="meta">
        {{
          average() === null
            ? ('reports.runwayAsk' | transloco)
            : ('reports.runwayAverage' | transloco: { months: months() })
        }}
        {{ 'reports.runwayTry' | transloco }}
      </p>
      <div class="form-grid no-print">
        <ui-field [label]="'reports.spendingMonthly' | transloco" [suffix]="'common.currency' | transloco">
          <input
            uiInput
            name="spending"
            uiNumber
            inputmode="decimal"
            min="0"
            step="1"
            [(ngModel)]="spending"
          />
        </ui-field>
        <ui-field [label]="'reports.withdrawalRate' | transloco" suffix="%">
          <input
            uiInput
            name="rate"
            uiNumber
            inputmode="decimal"
            min="0.1"
            max="100"
            step="0.1"
            [(ngModel)]="rate"
          />
        </ui-field>
      </div>
      <ui-details [label]="'common.howWeCount' | transloco">
        <p>{{ 'reports.runwayExplained' | transloco }}</p>
        <p>{{ 'reports.fireExplained' | transloco }}</p>
        <p>{{ 'reports.runwayLoansExplained' | transloco }}</p>
      </ui-details>
    </ui-card>
  `,
})
export class RunwayCard {
  /** Savings and investments without PPK. */
  readonly have = input.required<number>();
  /** Usual spending of a month and of how many full months it is the average; null: not known. */
  readonly average = input.required<number | null>();
  readonly months = input.required<number>();
  /** Typed over for a try; kept nowhere. */
  protected readonly spending = linkedSignal(() => this.average());
  protected readonly rate = signal<number | null>(USUAL_RATE);
  protected readonly result = computed(() => runway(this.have(), this.spending(), this.rate()));
  protected readonly whole = (x: number) => money(x, { digits: 0 });
  /** Never a whole before it is one. */
  protected readonly share = (x: number) => percent(x < 1 ? Math.floor(x * 1000) / 1000 : x);
  protected readonly lasts = computed(() => {
    const { months } = this.result()!;
    if (months === Infinity) return tr('reports.runwayForever');
    if (months >= LONG_YEARS * 12) return tr('reports.runwayLong', { years: LONG_YEARS });
    return months ? span(months) : tr('reports.runwayUnderMonth');
  });
}

import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
} from '@angular/core';
import { type CalendarDay, monthSpans, moveDay, shortAmount } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * Days in one row, each with the shape of its main event and the day's sum. A day is a button;
 * the arrows move between days, Page Up and Down by a week, Home and End to the ends.
 */
@Component({
  selector: 'app-payment-calendar',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="scroller">
      <div
        class="strip"
        role="group"
        [attr.aria-label]="'bills.days' | transloco"
        [style.--days]="days().length"
        (keydown)="key($event)"
      >
        @for (m of spans(); track m.label; let first = $first) {
          <span
            class="month"
            [class.first]="first"
            [style.grid-column]="'span ' + m.days"
            aria-hidden="true"
            >{{ m.label }}</span
          >
        }
        @for (d of days(); track d.date) {
          <button
            type="button"
            class="day"
            [class.weekend]="d.weekend"
            [attr.aria-pressed]="d.date === selected()"
            [attr.data-date]="d.date"
            [tabIndex]="d.date === selected() ? 0 : -1"
            (click)="selected.set(d.date)"
          >
            <span class="visually-hidden">{{ d.label }}</span>
            <span class="wd" aria-hidden="true">{{ d.week }}</span>
            <span class="n" aria-hidden="true">{{ d.n }}</span>
            <span class="mark-box" aria-hidden="true"
              ><span class="mark" [class]="d.kind ?? 'none'"></span
            ></span>
            <span class="amt" aria-hidden="true" [class.in]="d.net > 0" [class.flag]="d.kind === 'price'">{{
              d.events.length ? short(d.net) : ''
            }}</span>
          </button>
        }
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .scroller {
      position: relative;
      margin: 0 -6px;
      padding: 0 6px 6px;
      overflow-x: auto;
    }
    .strip {
      display: grid;
      grid-template-columns: repeat(var(--days), minmax(33px, 1fr));
      gap: 2px;
    }
    @media (max-width: 1240px) {
      .strip {
        grid-template-columns: repeat(var(--days), minmax(42px, 1fr));
      }
    }
    .month {
      padding: 0 0 6px 6px;
      border-bottom: 2px solid var(--context);
      font-size: var(--type-m);
      font-weight: 500;
      white-space: nowrap;
    }
    .month.first {
      border-color: var(--text);
    }
    .month + .month {
      margin-left: 6px;
    }
    .day {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      min-height: 96px;
      padding: 8px 0 10px;
      border: 0;
      border-radius: var(--radius);
      background: none;
      color: var(--text);
    }
    .day.weekend {
      background: var(--bg);
    }
    .day:hover {
      background: var(--sunk);
    }
    .day:focus-visible {
      outline-offset: -2px;
    }
    .day[aria-pressed='true'] {
      background: var(--card);
      box-shadow: inset 0 0 0 2px var(--text);
    }
    .wd {
      min-height: 1.2em;
      color: var(--text-2);
      font-size: var(--type-s);
      font-weight: 500;
      line-height: 1.2;
    }
    .n {
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .mark-box {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 20px;
    }
    .mark.none {
      width: 4px;
      height: 4px;
      border-radius: var(--round);
      background: var(--context);
    }
    .mark.payment,
    .mark.loan {
      width: 12px;
      height: 12px;
      border-radius: var(--round);
      background: var(--accent);
    }
    .mark.price {
      width: 10px;
      height: 10px;
      border-radius: 1px;
      background: var(--err);
      transform: rotate(45deg);
    }
    .mark.income {
      width: 13px;
      height: 12px;
      background: var(--ok);
      clip-path: polygon(50% 0, 100% 100%, 0 100%);
    }
    .amt {
      min-height: 34px;
      font-size: var(--type-xs);
      font-weight: 500;
      font-variant-numeric: tabular-nums;
      line-height: 1.3;
      text-align: center;
    }
    .amt.in {
      color: var(--ok);
    }
    .amt.flag {
      color: var(--err);
    }
  `,
})
export class PaymentCalendar {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly days = input.required<CalendarDay[]>();
  readonly selected = model.required<string>();

  protected readonly spans = computed(() => monthSpans(this.days()));
  protected readonly short = shortAmount;

  constructor() {
    // The chosen day may lie beyond the edge of a narrow screen.
    afterRenderEffect(() => {
      const date = this.selected();
      this.days();
      const scroller = this.host.querySelector<HTMLElement>('.scroller');
      const day = this.host.querySelector<HTMLElement>(`[data-date="${date}"]`);
      if (!scroller || !day) return;
      const seen =
        day.offsetLeft >= scroller.scrollLeft &&
        day.offsetLeft + day.offsetWidth <= scroller.scrollLeft + scroller.clientWidth;
      if (!seen) scroller.scrollLeft = day.offsetLeft - (scroller.clientWidth - day.offsetWidth) / 2;
    });
  }

  protected key(e: KeyboardEvent) {
    const days = this.days();
    const at = moveDay(
      days.findIndex((d) => d.date === this.selected()),
      e.key,
      days.length,
    );
    if (at === null) return;
    e.preventDefault();
    this.selected.set(days[at].date);
    this.host.querySelector<HTMLElement>(`[data-date="${days[at].date}"]`)?.focus();
  }
}

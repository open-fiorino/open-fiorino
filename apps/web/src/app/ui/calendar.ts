import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../core/i18n';
import { addDays, addMonths, daysIn, firstWeekday, placesBefore, sameDay, within } from './calendar-days';
import { longMonth, shortMonths, weekday, weekdays } from './format';
import { Icon } from './icon';

interface Cell {
  value: string;
  label: string | number;
  name: string;
  now: boolean;
  empty: boolean;
  off: boolean;
}

/**
 * The one calendar of the app: a month of days, or a year of months. The name of the month opens its year. The arrows
 * walk it, also past its edge; Page Up and Page Down go by a month (a year of months: by a year).
 */
@Component({
  selector: 'ui-calendar',
  imports: [TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="top">
      <button type="button" [attr.aria-label]="before()" (click)="turn(-1)">
        <ui-icon name="left" [size]="18" />
      </button>
      @if (days()) {
        <button type="button" class="title" (click)="toYear()">
          <span aria-live="polite">{{ title() }}</span><ui-icon name="chevron" [size]="16" />
        </button>
      } @else {
        <strong aria-live="polite">{{ title() }}</strong>
      }
      <button type="button" [attr.aria-label]="after()" (click)="turn(1)">
        <ui-icon name="right" [size]="18" />
      </button>
    </div>
    @if (days()) {
      <div class="names" aria-hidden="true">
        @for (n of names; track $index) {
          <span>{{ n }}</span>
        }
      </div>
    }
    <div class="grid" [class.days]="days()" (keydown)="move($event)">
      @for (c of cells(); track c.value; let first = $first) {
        <button
          type="button"
          [class.now]="c.now"
          [class.empty]="c.empty"
          [style.grid-column-start]="first && days() ? places() + 1 : null"
          [attr.data-value]="c.value"
          [attr.tabindex]="c.value === cursor() ? 0 : -1"
          [attr.aria-pressed]="c.value === chosen()"
          [attr.aria-current]="c.now ? 'date' : null"
          [attr.aria-disabled]="c.off || null"
          [attr.aria-label]="c.name"
          (click)="press(c)"
        >
          {{ c.label }}
        </button>
      }
    </div>
    <div class="bottom">
      <button type="button" [attr.aria-disabled]="nowOff() || null" (click)="nowOff() || pick.emit(now())">
        {{ (kind() === 'day' ? 'ui.today' : 'ui.currentMonth') | transloco }}
      </button>
      @if (clearable() && value()) {
        <button type="button" (click)="pick.emit('')">{{ 'ui.clear' | transloco }}</button>
      }
    </div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: var(--type-base);
    }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 0;
      height: 40px;
      padding: 0;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: var(--text);
    }
    button:hover {
      background: var(--sunk);
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .top > button {
      width: 40px;
    }
    .top .title {
      width: auto;
      gap: 6px;
      padding: 0 12px;
    }
    .title,
    strong {
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .title ui-icon {
      color: var(--text-2);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
    }
    /* Six weeks of room, so the panel does not jump from month to month. */
    .days {
      grid-template-rows: repeat(6, 36px);
      gap: 2px;
    }
    .names,
    .days {
      grid-template-columns: repeat(7, 1fr);
    }
    .days button {
      height: 36px;
      font-variant-numeric: tabular-nums;
    }
    .names {
      display: grid;
      color: var(--text-2);
      font-size: var(--type-xs);
      text-align: center;
    }
    .empty {
      color: var(--text-2);
    }
    .now {
      box-shadow: inset 0 0 0 1px var(--field);
    }
    button[aria-disabled] {
      background: none;
      color: var(--text-2);
      opacity: 0.45;
      cursor: not-allowed;
    }
    button[aria-pressed='true'] {
      background: var(--action);
      color: #fff;
      font-weight: 500;
      opacity: 1;
    }
    .bottom {
      display: flex;
      border-top: 1px solid var(--line);
      padding-top: 4px;
    }
    .bottom button {
      flex: 1;
      font-size: var(--type-m);
    }
  `,
})
export class Calendar {
  private readonly injector = inject(Injector);
  readonly kind = input.required<'day' | 'month'>();
  /** `YYYY-MM-DD` or `YYYY-MM`; empty when nothing is picked. */
  readonly value = input('');
  readonly min = input('');
  readonly max = input('');
  readonly clearable = input(false);
  /** Months with data, in any order; without it none is pale. */
  readonly known = input<readonly string[] | null>(null);
  /** The picked day or month, or nothing after clearing. */
  readonly pick = output<string>();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private readonly first = firstWeekday(navigator.language);
  protected readonly names = weekdays(this.first);
  private readonly today = new Date().toLocaleDateString('sv-SE');
  protected readonly now = computed(() => (this.kind() === 'day' ? this.today : this.today.slice(0, 7)));
  protected readonly nowOff = computed(() => this.isOff(this.now()));
  /** A calendar of days shows a year of months while one is chosen from it. */
  private readonly year = signal(false);
  protected readonly days = computed(() => this.kind() === 'day' && !this.year());

  /** Where the arrows are: a day, or a month in a year. */
  protected readonly cursor = linkedSignal(() => this.start());
  private readonly month = computed(() => this.cursor().slice(0, 7));
  protected readonly places = computed(() => placesBefore(this.month(), this.first));
  protected readonly title = computed(() =>
    this.days() ? longMonth(this.month()) : this.month().slice(0, 4),
  );
  protected readonly before = computed(() => tr(this.days() ? 'ui.previousMonth' : 'ui.previousYear'));
  protected readonly after = computed(() => tr(this.days() ? 'ui.nextMonth' : 'ui.nextYear'));
  /** The picked value as this view shows it. */
  protected readonly chosen = computed(() => (this.year() ? this.value().slice(0, 7) : this.value()));

  protected readonly cells = computed<Cell[]>(() => {
    const month = this.month();
    if (this.days())
      return Array.from({ length: daysIn(month) }, (_, i) => {
        const value = `${month}-${String(i + 1).padStart(2, '0')}`;
        const name = `${weekday(value)} ${value.slice(0, 4)}`;
        return { value, label: i + 1, name, now: value === this.today, empty: false, off: this.isOff(value) };
      });
    const known = this.known() && new Set(this.known());
    return shortMonths().map((label, i) => {
      const value = `${month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`;
      const now = value === this.today.slice(0, 7);
      const empty = !!known && !known.has(value);
      return { value, label, name: longMonth(value), now, empty, off: this.isOff(value) };
    });
  });

  private start() {
    return within(this.value() || this.now(), this.min(), this.max());
  }

  /** A month is out of reach only when all its days are. */
  private isOff(value: string) {
    const [min, max] = [this.min(), this.max()].map((limit) => limit.slice(0, value.length));
    return (!!min && value < min) || (!!max && value > max);
  }

  protected press(c: Cell) {
    if (c.off) return;
    if (!this.year()) return this.pick.emit(c.value);
    this.year.set(false);
    const day = this.value() || this.today;
    this.go(within(`${c.value}-${this.dayFor(c.value, day)}`, this.min(), this.max()));
  }
  private dayFor = (month: string, day: string) =>
    String(Math.min(Number(day.slice(8)), daysIn(month))).padStart(2, '0');

  protected toYear() {
    this.year.set(true);
    this.go(this.month());
  }

  /** The arrows beside the title keep the focus where it is. */
  protected turn(n: number) {
    this.cursor.update((c) => this.jump(c, n));
  }
  private jump = (from: string, n: number) => (this.days() ? sameDay(from, n) : addMonths(from, n * 12));

  protected move(e: KeyboardEvent) {
    const from = this.cursor();
    const row = this.days() ? 7 : 3;
    const step = (n: number) => (this.days() ? addDays(from, n) : addMonths(from, n));
    const at = this.days()
      ? (this.places() + Number(from.slice(8)) - 1) % 7
      : (Number(from.slice(5)) - 1) % 3;
    const to: Record<string, () => string> = {
      ArrowLeft: () => step(-1),
      ArrowRight: () => step(1),
      ArrowUp: () => step(-row),
      ArrowDown: () => step(row),
      Home: () => step(-at),
      End: () => step(row - 1 - at),
      PageUp: () => this.jump(from, -1),
      PageDown: () => this.jump(from, 1),
    };
    const next = to[e.key];
    if (!next) return;
    e.preventDefault();
    this.go(next());
  }

  private go(value: string) {
    this.cursor.set(value);
    // Together with the new days: a key pressed in between would go to a day that is gone.
    afterNextRender(() => this.focus(), { injector: this.injector });
  }

  /** From the picked day, or today, every time the panel opens. */
  open() {
    this.year.set(false);
    this.go(this.start());
    // The panel itself may show only now.
    setTimeout(() => this.focus());
  }

  private focus() {
    this.host.querySelector<HTMLElement>('.grid [tabindex="0"]')?.focus();
  }
}

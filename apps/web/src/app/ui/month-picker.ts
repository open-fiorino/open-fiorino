import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  linkedSignal,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { longMonth, shortMonths } from './format';
import { Icon } from './icon';
import { TranslocoPipe } from '@jsverse/transloco';

/** `YYYY-MM` with a real month. */
export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** `YYYY-MM` plus or minus months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
}

/**
 * The shown month (`YYYY-MM`) between arrows to the ones beside it. Its name opens a year of months to jump
 * to. `known`: months that have data; the others are pale, but may be picked, as a plan can go ahead.
 */
@Component({
  selector: 'ui-month-picker',
  imports: [TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:pointerdown)': 'outside($event)',
    '(keydown.escape)': 'close(true); $event.stopPropagation()',
  },
  template: `
    <div class="bar" role="group" [attr.aria-label]="'ui.pickMonth' | transloco">
      <button type="button" [attr.aria-label]="'ui.previousMonth' | transloco" (click)="value.set(shift(-1))">
        <ui-icon name="left" [size]="20" />
      </button>
      <button
        #name
        type="button"
        class="name"
        aria-haspopup="dialog"
        [attr.aria-expanded]="open()"
        (click)="open() ? close() : show()"
      >
        <span aria-live="polite">{{ label() }}</span><ui-icon name="chevron" [size]="16" />
      </button>
      <button type="button" [attr.aria-label]="'ui.nextMonth' | transloco" (click)="value.set(shift(1))">
        <ui-icon name="right" [size]="20" />
      </button>
    </div>
    @if (open()) {
      <div class="panel" role="dialog" [attr.aria-label]="'ui.pickMonth' | transloco">
        <div class="year">
          <button
            type="button"
            [attr.aria-label]="'ui.previousYear' | transloco"
            (click)="year.set(year() - 1)"
          >
            <ui-icon name="left" [size]="18" />
          </button>
          <strong aria-live="polite">{{ year() }}</strong>
          <button type="button" [attr.aria-label]="'ui.nextYear' | transloco" (click)="year.set(year() + 1)">
            <ui-icon name="right" [size]="18" />
          </button>
        </div>
        <div class="grid" #grid (keydown)="move($event)">
          @for (m of months(); track m.value) {
            <button
              type="button"
              [class.now]="m.now"
              [class.empty]="m.empty"
              [attr.aria-pressed]="m.value === value()"
              [attr.aria-current]="m.now ? 'date' : null"
              [attr.aria-label]="m.name"
              (click)="pick(m.value)"
            >
              {{ m.label }}
            </button>
          }
        </div>
        <button type="button" class="today" (click)="pick(current)">
          {{ 'ui.currentMonth' | transloco }}
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      position: relative;
      display: inline-block;
    }
    .bar {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px;
      border-radius: var(--radius-s);
      background: var(--sunk);
    }
    button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 40px;
      height: 40px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
      color: inherit;
    }
    button:hover {
      background: var(--card);
    }
    .name {
      gap: 6px;
      min-width: 170px;
      padding: 0 12px 0 14px;
      background: var(--card);
      font-weight: 500;
    }
    .name ui-icon {
      color: var(--text-2);
    }
    .name:hover {
      box-shadow: inset 0 0 0 1px var(--field);
    }
    .panel {
      position: absolute;
      top: calc(100% + 6px);
      right: 0;
      z-index: 4;
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 280px;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      box-shadow: 0 8px 24px rgb(6 27 49 / 0.14);
    }
    .year {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .year strong {
      font-weight: 500;
      font-variant-numeric: tabular-nums;
    }
    .panel button:hover {
      background: var(--sunk);
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 4px;
    }
    .grid .empty {
      color: var(--text-2);
      opacity: 0.75;
    }
    .grid .now {
      box-shadow: inset 0 0 0 1px var(--field);
    }
    .grid button[aria-pressed='true'] {
      background: var(--action);
      color: #fff;
      font-weight: 500;
      opacity: 1;
    }
    .today {
      border-top: 1px solid var(--line);
      font-size: var(--type-m);
    }
    @media (max-width: 760px) {
      .panel {
        right: auto;
        left: 0;
      }
    }
  `,
})
export class MonthPicker {
  readonly value = model.required<string>();
  /** Months with data, in any order; without it none is pale. */
  readonly known = input<readonly string[] | null>(null);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly name = viewChild.required<ElementRef<HTMLElement>>('name');
  private readonly grid = viewChild<ElementRef<HTMLElement>>('grid');

  protected readonly label = computed(() => longMonth(this.value()));
  protected readonly open = signal(false);
  protected readonly current = new Date().toLocaleDateString('sv-SE').slice(0, 7);
  protected readonly year = linkedSignal(() => Number(this.value().slice(0, 4)));
  protected readonly months = computed(() => {
    const known = this.known() && new Set(this.known());
    return shortMonths().map((label, i) => {
      const value = `${this.year()}-${String(i + 1).padStart(2, '0')}`;
      return {
        value,
        label,
        name: longMonth(value),
        now: value === this.current,
        empty: !!known && !known.has(value),
      };
    });
  });

  protected shift(n: number) {
    return addMonths(this.value(), n);
  }

  protected show() {
    this.year.set(Number(this.value().slice(0, 4)));
    this.open.set(true);
    // The chosen month takes the focus, so the arrow keys go on from it.
    setTimeout(() => this.buttons()[Number(this.value().slice(5)) - 1]?.focus());
  }

  protected close(focus = false) {
    if (!this.open()) return;
    this.open.set(false);
    if (focus) this.name().nativeElement.focus();
  }

  protected pick(month: string) {
    this.value.set(month);
    this.close(true);
  }

  protected outside(e: Event) {
    if (!this.host.contains(e.target as Node)) this.close();
  }

  /** Arrows walk the grid; past its edge they go on in the next or the previous year. */
  protected move(e: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
    if (!step) return;
    e.preventDefault();
    const at = this.buttons().indexOf(document.activeElement as HTMLButtonElement);
    const to = at + step;
    if (to < 0 || to > 11) this.year.update((y) => y + Math.sign(step));
    setTimeout(() => this.buttons()[(to + 12) % 12]?.focus());
  }

  private buttons() {
    return [...(this.grid()?.nativeElement.querySelectorAll('button') ?? [])];
  }
}

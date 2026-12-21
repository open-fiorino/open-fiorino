import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  model,
  signal,
  viewChild,
} from '@angular/core';
import { Calendar } from './calendar';
import { addMonths } from './calendar-days';
import { longMonth } from './format';
import { Icon } from './icon';
import { TranslocoPipe } from '@jsverse/transloco';

/**
 * The shown month (`YYYY-MM`) between arrows to the ones beside it. Its name opens a year of months to jump
 * to. `known`: months that have data; the others are pale, but may be picked, as a plan can go ahead.
 */
@Component({
  selector: 'ui-month-picker',
  imports: [TranslocoPipe, Calendar, Icon],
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
        <ui-calendar kind="month" [value]="value()" [known]="known()" (pick)="pick($event)" />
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
      width: 280px;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      box-shadow: 0 8px 24px rgb(6 27 49 / 0.14);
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
  private readonly calendar = viewChild(Calendar);
  protected readonly label = computed(() => longMonth(this.value()));
  protected readonly open = signal(false);

  protected shift(n: number) {
    return addMonths(this.value(), n);
  }

  protected show() {
    this.open.set(true);
    // The chosen month takes the focus, so the arrow keys go on from it.
    setTimeout(() => this.calendar()?.open());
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
}

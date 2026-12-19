import { ChangeDetectionStrategy, Component, computed, model } from '@angular/core';
import { longMonth } from './format';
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

/** Previous and next month around the shown one (`YYYY-MM`). */
@Component({
  selector: 'ui-month-picker',
  imports: [TranslocoPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="group" [attr.aria-label]="'ui.pickMonth' | transloco">
      <button type="button" [attr.aria-label]="'ui.previousMonth' | transloco" (click)="value.set(shift(-1))">
        <ui-icon name="left" [size]="20" />
      </button>
      <span aria-live="polite">{{ label() }}</span>
      <button type="button" [attr.aria-label]="'ui.nextMonth' | transloco" (click)="value.set(shift(1))">
        <ui-icon name="right" [size]="20" />
      </button>
    </div>
  `,
  styles: `
    div {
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
      width: 40px;
      height: 40px;
      border: 0;
      border-radius: var(--radius-s);
      background: none;
    }
    button:hover {
      background: var(--card);
    }
    span {
      min-width: 150px;
      padding: 0 14px;
      border-radius: var(--radius-s);
      background: var(--card);
      font-weight: 500;
      line-height: 40px;
      text-align: center;
    }
  `,
})
export class MonthPicker {
  readonly value = model.required<string>();
  protected readonly label = computed(() => longMonth(this.value()));
  protected shift(n: number) {
    return addMonths(this.value(), n);
  }
}

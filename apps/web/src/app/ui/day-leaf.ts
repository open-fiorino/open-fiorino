import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { shortMonth } from './format';

/** A leaf of a calendar: the month on a strip in the accent of the pillar, the day under it. Decorative. */
@Component({
  selector: 'ui-day-leaf',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `<i>{{ month() }}</i
    ><b class="num">{{ day() }}</b>`,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      width: 48px;
      height: 52px;
      overflow: hidden;
      border: 1px solid var(--line);
      border-radius: var(--radius-s);
      background: var(--card);
      text-align: center;
    }
    i {
      background: var(--accent);
      color: var(--card);
      font-size: var(--type-xs);
      font-style: normal;
      font-weight: 500;
      line-height: 18px;
    }
    b {
      flex: 1;
      display: grid;
      place-items: center;
      font-size: var(--type-xl);
      font-weight: 500;
      letter-spacing: -0.02em;
    }
  `,
})
export class DayLeaf {
  /** `2026-12-29`. */
  readonly date = input.required<string>();
  protected readonly month = computed(() => shortMonth(this.date()));
  protected readonly day = computed(() => Number(this.date().slice(8, 10)));
}

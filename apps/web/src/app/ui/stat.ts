import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** One named number. */
@Component({
  selector: 'ui-stat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="label">{{ label() }}</span
    ><strong [class.up]="tone() === 'up'" [class.down]="tone() === 'down'"><ng-content /></strong>
    @if (note()) {
      <span class="meta">{{ note() }}</span>
    }`,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .label {
      color: var(--text-2);
      font-size: 0.875rem;
      font-weight: 600;
    }
    strong {
      font-family: var(--display);
      font-size: var(--stat-size, 1.3125rem);
      word-spacing: 0.02em;
      line-height: 1.3;
      white-space: nowrap;
    }
    @media (max-width: 420px) {
      strong {
        font-size: min(var(--stat-size, 1.125rem), 1.125rem);
        word-spacing: 0;
      }
    }
  `,
})
export class Stat {
  readonly label = input.required<string>();
  readonly note = input('');
  readonly tone = input<'none' | 'up' | 'down'>('none');
}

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
      font-size: var(--type-m);
    }
    strong {
      font-size: var(--stat-size, var(--type-xl));
      word-spacing: 0.02em;
      line-height: 1.3;
      white-space: nowrap;
    }
    @media (max-width: 420px) {
      strong {
        font-size: min(var(--stat-size, var(--type-l)), var(--type-l));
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

import { ChangeDetectionStrategy, Component } from '@angular/core';

/** A row of `ui-stat` in equal columns that wraps on narrow screens; `--stat-min` widens them for long amounts. */
@Component({
  selector: 'ui-stats',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '<ng-content />',
  styles: `
    :host {
      display: grid;
      /* The part in rem gives a whole line to each number when text is enlarged. */
      grid-template-columns: repeat(
        auto-fit,
        minmax(min(max(min(var(--stat-min, 144px), 46%), 6.6rem), 100%), 1fr)
      );
      gap: 16px 22px;
    }
    /* Under something else in a card, a hairline sets the row apart. */
    :host(.ruled) {
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
  `,
})
export class Stats {}

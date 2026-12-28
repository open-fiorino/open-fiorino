import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** White panel. `heading` fills the title; put controls into `<ng-container uiCardActions>`. */
@Component({
  selector: 'ui-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.tint]': 'tint()' },
  template: `
    @if (heading()) {
      <header>
        <div>
          <h2>{{ heading() }}</h2>
          @if (lead()) {
            <p class="meta">{{ lead() }}</p>
          }
        </div>
        <ng-content select="[uiCardActions]" />
      </header>
    }
    <ng-content />
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
      min-width: 0;
      padding: 24px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
    }
    :host(.tint) {
      /* Tracks and lines inside keep their contrast. */
      --sunk: #fff;
      --line: color-mix(in srgb, var(--accent-2) 45%, #fff);
      background: var(--tint);
    }
    /* A control on a line of its own reaches up by as much as one beside the title (styles.css), so the row gap allows for it. */
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 24px 16px;
    }
    header p {
      margin-top: var(--lead-gap, 0);
    }
    /* A longer lead breaks into lines sooner than it pushes the controls down. */
    header > div {
      flex: 1 1 0;
      min-width: min(140px, 100%);
    }
    /* Beside a wide control: the title takes a whole line sooner than it breaks into three. */
    :host(.wide-title) header > div {
      min-width: min(240px, 100%);
    }
    @media (max-width: 760px) {
      :host {
        padding: 16px;
      }
    }
  `,
})
export class Card {
  readonly heading = input('');
  readonly lead = input('');
  /** Lavender: for one short card of numbers that should stand out, never for a table or a chart. */
  readonly tint = input(false);
}

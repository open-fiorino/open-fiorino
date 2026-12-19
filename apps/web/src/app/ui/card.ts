import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** White panel. `heading` fills the title; put controls into `<ng-container uiCardActions>`. */
@Component({
  selector: 'ui-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.wash]': 'wash()' },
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
    :host(.wash) {
      background: var(--wash), var(--card);
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px 16px;
    }
    /* A longer lead breaks into lines sooner than it pushes the controls down. */
    header > div {
      flex: 1 1 0;
      min-width: min(140px, 100%);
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
  /** A breath of the pillar's colour in the corner: for the one card that opens a screen. */
  readonly wash = input(false);
}

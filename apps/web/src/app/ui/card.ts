import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** White panel. `heading` fills the title; put controls into `<ng-container uiCardActions>`. */
@Component({
  selector: 'ui-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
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
      box-shadow: var(--shadow);
    }
    /* A card of a pillar outside its screen: a soft glow of its accent in the corner. */
    :host([data-pillar]) {
      background: radial-gradient(80% 60% at 100% 0, var(--glow), transparent), var(--card);
    }
    header {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px 16px;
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
}

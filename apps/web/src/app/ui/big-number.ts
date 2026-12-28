import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Pill } from './pill';

export interface BigNumberPill {
  kind: 'neutral' | 'ok' | 'warn' | 'err';
  label: string;
}

/** The one large number a screen opens with: its label as the heading of the card, the change in a pill, a line under. */
@Component({
  selector: 'ui-big-number',
  imports: [Pill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.corner]': 'corner()', '[class.titled]': 'titled()' },
  template: `
    <div class="text">
      <h2>{{ label() }}</h2>
      <div class="line">
        <p class="big num" [class.down]="down()">{{ amount() }}</p>
        @if (pill(); as p) {
          <ui-pill [kind]="p.kind">{{ p.label }}</ui-pill>
        }
      </div>
      @if (note()) {
        <p class="note num" [class.meta]="!titled()">{{ note() }}</p>
      }
    </div>
    <ng-content select="[uiCardActions]" />
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 24px 16px;
    }
    .text {
      display: grid;
      flex: 1 1 0;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: start;
      column-gap: 12px;
      min-width: min(240px, 100%);
      container-type: inline-size;
    }
    h2 {
      grid-area: 1 / 1;
      color: var(--text-2);
      font-size: var(--type-m);
      font-weight: 400;
      line-height: 1.5;
      letter-spacing: 0;
    }
    :host(.titled) h2 {
      color: inherit;
      font-size: var(--type-l);
      font-weight: 500;
      line-height: 1.2;
      letter-spacing: var(--tight);
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      grid-area: 2 / 1 / 3 / -1;
      align-items: center;
      gap: 4px 12px;
      margin-top: 4px;
    }
    /* Whole at any width and text size: the number shrinks with its card before it would scroll sideways. */
    .big {
      font-size: min(var(--type-3xl), 13cqi);
      font-weight: 500;
      line-height: 1.05;
      letter-spacing: var(--tight-display);
    }
    ui-pill {
      max-width: 100%;
      white-space: normal;
    }
    ui-pill.neutral {
      background: var(--accent-soft);
    }
    .note {
      grid-area: 3 / 1 / 4 / -1;
      margin-top: 4px;
    }
    :host(.corner) .line {
      display: contents;
    }
    :host(.corner) .big {
      grid-area: 2 / 1 / 3 / -1;
      margin-top: 4px;
    }
    :host(.corner) ui-pill {
      grid-area: 1 / 2;
      justify-self: end;
    }
    :host(.corner.titled) ui-pill {
      align-self: center;
    }
    @media (max-width: 760px) {
      :host(.corner:not(.titled)) ui-pill {
        grid-area: 3 / 1 / 4 / -1;
        justify-self: start;
        margin-top: 8px;
      }
      :host(.corner:not(.titled)) .note {
        grid-row: 4;
      }
    }
  `,
})
export class BigNumber {
  readonly label = input.required<string>();
  readonly amount = input.required<string>();
  /** The change; null when it cannot be counted. */
  readonly pill = input<BigNumberPill | null>(null);
  readonly note = input('');
  /** The pill in the corner of the card, beside the label; on a phone under the number. Else beside the number. */
  readonly corner = input(false);
  /** The label as a card title and the line as text: for a card that is the number alone. */
  readonly titled = input(false);
  readonly down = input(false);
}

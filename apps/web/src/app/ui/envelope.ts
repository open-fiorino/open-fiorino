import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * An envelope with a copper card sticking out: the higher the card, the more is left.
 * Over the plan the card is gone and the envelope turns red and striped.
 */
@Component({
  selector: 'ui-envelope',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="back"></span>
    <span class="flap"></span>
    <span class="card" [style.top]="top()"></span>
    <svg class="front" viewBox="0 0 160 62" preserveAspectRatio="none">
      <path d="M0 0 L80 30 L160 0 V56 Q160 62 154 62 H6 Q0 62 0 56 Z" />
    </svg>
  `,
  host: { 'aria-hidden': 'true', '[class.over]': 'over()', '[class.empty]': 'level() <= 0' },
  styles: `
    :host {
      position: relative;
      display: block;
      width: 100%;
      aspect-ratio: 16 / 11;
      isolation: isolate;
    }
    span,
    svg {
      position: absolute;
      display: block;
    }
    .back {
      inset: 20% 0 0;
      border-radius: var(--radius-s);
      background: var(--line);
    }
    .flap {
      inset: 0 0 auto;
      height: 21%;
      background: var(--field);
      clip-path: polygon(0 100%, 6% 38%, 50% 0, 94% 38%, 100% 100%);
    }
    .card {
      right: 9%;
      bottom: 6%;
      left: 9%;
      border-radius: var(--radius-xs);
      background: var(--money);
      box-shadow:
        inset 0 0 0 5px rgb(255 255 255 / 0),
        inset 0 0 0 6px rgb(255 255 255 / 0.4);
      transition: top 0.6s cubic-bezier(0.23, 1, 0.32, 1);
    }
    .front {
      right: 0;
      bottom: 0;
      left: 0;
      width: 100%;
      height: 56%;
      fill: var(--sunk);
      stroke: var(--line);
      stroke-width: 1;
      vector-effect: non-scaling-stroke;
    }
    :host(.over) .back,
    :host(.over) .flap {
      background: var(--err-soft);
    }
    :host(.over) .card,
    :host(.empty) .card {
      display: none;
    }
    :host(.over) .front {
      fill: var(--err-soft);
      stroke: var(--err);
    }
    :host(.over)::after {
      content: '';
      position: absolute;
      inset: 44% 0 0;
      z-index: 1;
      clip-path: polygon(0 0, 50% 48%, 100% 0, 100% 100%, 0 100%);
      border-radius: 0 0 var(--radius-s) var(--radius-s);
      background: repeating-linear-gradient(
        135deg,
        var(--err-soft) 0 6px,
        color-mix(in srgb, var(--err) 22%, var(--card)) 6px 12px
      );
    }
  `,
})
export class Envelope {
  /** Share of the plan still left, 0 to 1. */
  readonly level = input(0);
  readonly over = input(false);
  protected readonly top = computed(() => `${40 - Math.min(Math.max(this.level(), 0), 1) * 32}%`);
}

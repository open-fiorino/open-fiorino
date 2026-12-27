import { ChangeDetectionStrategy, Component } from '@angular/core';

/** A tick drawn by hand in a circle, stroke by stroke unless the person asks for less motion: something is done. */
@Component({
  selector: 'ui-tick',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `<svg width="44" height="44" viewBox="0 0 44 44">
    <path pathLength="1" d="M31 8C21 2 6 8 5 22S16 41 26 39S41 25 37 14" />
    <path pathLength="1" d="M14 22C17 25 19 28 20 31C23 23 28 16 34 11" />
  </svg>`,
  styles: `
    :host {
      display: grid;
      place-items: center;
      color: var(--up);
    }
    svg {
      fill: none;
      stroke: currentColor;
      stroke-width: 3;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    @media (prefers-reduced-motion: no-preference) {
      path {
        stroke-dasharray: 1;
        animation: draw 0.4s ease-out both;
      }
      path + path {
        animation-duration: 0.25s;
        animation-delay: 0.25s;
      }
    }
    @keyframes draw {
      from {
        stroke-dashoffset: 1;
      }
      to {
        stroke-dashoffset: 0;
      }
    }
  `,
})
export class Tick {}

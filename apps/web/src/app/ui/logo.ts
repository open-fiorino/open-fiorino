import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injectable,
  input,
  signal,
} from '@angular/core';
import { LOGO_LARGE, logoPieces } from './drawing/logo';

/** Whether the logo has drawn itself since the page was loaded: it does so once, wherever it shows first. */
@Injectable({ providedIn: 'root' })
export class LogoDrawn {
  private done = false;
  /** True for the first who asks. */
  first(): boolean {
    const first = !this.done;
    this.done = true;
    return first;
  }
}

/**
 * The logo: a circle drawn by one hand. The first one after the page loads draws itself in a second; it holds nothing
 * up, and people who want less motion see it finished. Decorative, as the name of the app stands beside; a link with the
 * logo alone needs a name of its own.
 */
@Component({
  selector: 'ui-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[class.drawing]': 'drawing()',
  },
  template: `<svg viewBox="8 8 184 184" fill="none" stroke-linecap="round" stroke-linejoin="round">
    @for (p of pieces(); track $index) {
      <path
        [attr.d]="p.d"
        [attr.stroke]="p.color"
        [attr.stroke-width]="p.width"
        [style.animation-delay.ms]="drawing() ? p.delay : null"
        (animationend)="$last && drawing.set(false)"
      />
    }
  </svg>`,
  styles: `
    :host {
      display: inline-block;
      flex: none;
    }
    svg {
      display: block;
      width: 100%;
      height: 100%;
    }
    @media (prefers-reduced-motion: no-preference) {
      /* Not opacity: it would give each piece a layer of its own, and a smooth scroll begun meanwhile may stop. */
      :host(.drawing) path {
        visibility: hidden;
        animation: logo 1ms linear forwards;
      }
    }
    @keyframes logo {
      to {
        visibility: visible;
      }
    }
  `,
})
export class Logo {
  readonly size = input(32);
  protected readonly drawing = signal(inject(LogoDrawn).first());
  protected readonly pieces = computed(() => logoPieces(this.size() >= LOGO_LARGE));
}

import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injectable,
  input,
  signal,
} from '@angular/core';
import { APP_NAME } from '../core/app-name';
import { WORDMARK_SHEET, WORDMARK_THIN, wordmark, type WordmarkInk } from './drawing/wordmark';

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

/** Width of the circle alone, in units of the drawing. */
const MARK = 200;
const S = WORDMARK_SHEET;
/** Width of the whole name for a height of 1. */
export const LOGO_WIDTH = S.width / S.height;

/**
 * The logo: the name of the app written by the line of a circle drawn by one hand, the circle being its O. Its size is
 * its height. Where the whole name does not fit, the circle stands alone. The first one after the page loads writes
 * itself in 1.2 s; it holds nothing up, and people who want less motion see it finished.
 */
@Component({
  selector: 'ui-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'img',
    'aria-label': APP_NAME,
    '[style.font-size.px]': 'height()',
    '[style.width.em]': 'WIDTH',
    '[style.min-width.em]': 'MARK / S.height',
    '[class.drawing]': 'drawing()',
    '[style.--capitals]': 'capitals()',
  },
  template: `@for (s of sheets(); track s.cls) {
    <svg
      [class]="s.cls"
      [attr.viewBox]="s.box"
      [style.width.em]="s.width"
      aria-hidden="true"
      fill="none"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      @for (p of s.pieces; track $index) {
        <path
          [attr.d]="p.d"
          [attr.stroke]="p.color"
          [attr.stroke-width]="p.width"
          [style.animation-delay.ms]="drawing() ? p.delay : null"
          (animationend)="$last && drawing.set(false)"
        />
      }
    </svg>
  }`,
  styles: `
    :host {
      display: block;
      flex: none;
      container-type: inline-size;
      max-width: 100%;
      height: 1em;
    }
    svg {
      display: block;
      height: 100%;
      overflow: visible;
    }
    .mark {
      display: none;
    }
    /* Just under the width of the whole name; a unit test keeps them together. */
    @container (width < 4.03em) {
      .word {
        display: none;
      }
      .mark {
        display: block;
      }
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
  protected readonly S = S;
  protected readonly MARK = MARK;
  protected readonly WIDTH = LOGO_WIDTH;
  /** Height in pixels; small letters take 3/8 of it, the rest is for the tall ones and the tail of the "p". */
  readonly height = input(40);
  /** Colour of the letters: dark on light, white on dark; `mono` makes the circle white too. */
  readonly ink = input<WordmarkInk>('dark');
  protected readonly drawing = signal(inject(LogoDrawn).first());
  private readonly drawn = computed(() => wordmark(this.height() < WORDMARK_THIN, this.ink()));
  /** Middle of the capital letters as a share of the height from the top, for those who centre them. */
  protected readonly capitals = computed(() => (this.drawn().capitals - S.y) / S.height);
  protected readonly sheets = computed(() => {
    const { pieces } = this.drawn();
    const box = (width: number) => `${S.x} ${S.y} ${width} ${S.height}`;
    return [
      { cls: 'word', box: box(S.width), width: LOGO_WIDTH, pieces },
      { cls: 'mark', box: box(MARK), width: MARK / S.height, pieces: pieces.filter((p) => p.circle) },
    ];
  });
}

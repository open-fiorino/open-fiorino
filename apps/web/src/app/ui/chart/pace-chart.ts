import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';

let charts = 0;
const TOP = 18;
const BOTTOM = 22;
const SIDE = 6;

/**
 * Money of a month added up day by day: against an even pace to `plan`, or beside another month (`compare`) when there
 * is no plan. Pointer, finger and arrow keys pick a day; what `say` tells of it stands in the line under the chart.
 */
@Component({
  selector: 'ui-pace-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.over]': 'over()' },
  template: `
    <div
      #plot
      class="plot"
      role="slider"
      tabindex="0"
      [attr.aria-label]="label()"
      aria-valuemin="1"
      [attr.aria-valuemax]="values().length"
      [attr.aria-valuenow]="at() + 1"
      [attr.aria-valuetext]="say()(at())"
      (pointermove)="point($event)"
      (pointerdown)="point($event)"
      (pointerleave)="leave($event)"
      (keydown)="key($event)"
      (blur)="picked.set(null)"
    >
      @if (size(); as s) {
        <svg [attr.width]="s.width" [attr.height]="s.height" aria-hidden="true">
          <defs>
            <linearGradient [attr.id]="uid + 'c'">
              <stop class="s0" />
              <stop class="s1" offset="0.55" />
              <stop class="s2" offset="1" />
            </linearGradient>
            <linearGradient [attr.id]="uid + 'f'" x2="0" y2="1">
              <stop stop-color="#fff" />
              <stop offset="1" stop-color="#fff" stop-opacity="0.1" />
            </linearGradient>
            <mask [attr.id]="uid + 'm'">
              <rect [attr.width]="s.width" [attr.height]="s.height" [attr.fill]="'url(#' + uid + 'f)'" />
            </mask>
          </defs>
          <line class="base" [attr.x2]="s.width" [attr.y1]="bottom()" [attr.y2]="bottom()" />
          @if (plan() !== null) {
            <line class="plan" [attr.x2]="s.width" [attr.y1]="y()(plan()!)" [attr.y2]="y()(plan()!)" />
            <text [attr.y]="y()(plan()!) - 6">{{ planLabel() }}</text>
          }
          @if (even(); as e) {
            <path class="even" [attr.d]="path(e)" />
            <text [attr.x]="name().x" [attr.y]="name().y" text-anchor="end">{{ evenLabel() }}</text>
          }
          <path
            [attr.d]="
              path(values()) +
              'L' +
              x()(values().length - 1) +
              ' ' +
              bottom() +
              'L' +
              x()(0) +
              ' ' +
              bottom() +
              'Z'
            "
            [attr.fill]="'url(#' + uid + 'c)'"
            [attr.mask]="'url(#' + uid + 'm)'"
          />
          <path class="line" pathLength="1" [attr.d]="path(values())" />
          @if (picked() !== null) {
            <line class="cross" [attr.x1]="x()(at())" [attr.x2]="x()(at())" y1="18" [attr.y2]="bottom()" />
          }
          <circle [attr.cx]="x()(at())" [attr.cy]="y()(values()[at()]!)" r="5" />
          @for (t of ticks(); track t.day) {
            <text [attr.x]="x()(t.day - 1)" [attr.y]="s.height - 5" [attr.text-anchor]="t.anchor">
              {{ t.label }}
            </text>
          }
        </svg>
      }
    </div>
    <p class="meta num" aria-hidden="true">{{ picked() === null ? hint() : say()(at()) }}</p>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      --ink: var(--accent);
    }
    :host(.over) {
      --ink: var(--err);
    }
    .plot {
      height: 158px;
      border-radius: var(--radius-xs);
      touch-action: pan-y;
      cursor: crosshair;
    }
    svg {
      display: block;
      overflow: visible;
    }
    text {
      fill: var(--text-2);
      font-size: var(--type-xs);
      font-variant-numeric: tabular-nums;
    }
    .base {
      stroke: var(--line);
    }
    .plan {
      stroke: var(--control);
    }
    .even {
      fill: none;
      stroke: var(--context);
      stroke-width: 1.5;
      stroke-dasharray: 4 4;
    }
    .line {
      fill: none;
      stroke: var(--ink);
      stroke-width: 2.25;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .cross {
      stroke: var(--text-2);
    }
    circle {
      fill: var(--ink);
      stroke: var(--card);
      stroke-width: 2;
    }
    .s0 {
      stop-color: #00c8f5;
      stop-opacity: 0.28;
    }
    .s1 {
      stop-color: #6238ff;
      stop-opacity: 0.22;
    }
    .s2 {
      stop-color: #ff2e9a;
      stop-opacity: 0.22;
    }
    p {
      min-height: 1.5em;
      margin: 2px 0 0;
    }
    @media (min-width: 961px) {
      .plot {
        height: 230px;
      }
    }
    @media (prefers-reduced-motion: no-preference) {
      .line {
        stroke-dasharray: 1;
        animation: draw 1.1s ease-out;
      }
      @keyframes draw {
        from {
          stroke-dashoffset: 1;
        }
      }
    }
  `,
})
export class PaceChart {
  readonly label = input.required<string>();
  /** The sum at the end of each day so far. */
  readonly values = input.required<number[]>();
  /** Days of the month. */
  readonly days = input.required<number>();
  readonly plan = input<number | null>(null);
  readonly planLabel = input('');
  /** Sums of another month, day by day. */
  readonly compare = input<number[] | null>(null);
  /** The name of the dashed line: even pace, or the other month. */
  readonly evenLabel = input('');
  /** The short name of the month, beside its last day. */
  readonly month = input('');
  readonly over = input(false);
  /** Under the chart until a day is picked. */
  readonly hint = input('');
  /** What is told of the day at an index. */
  readonly say = input.required<(i: number) => string>();

  protected readonly uid = `pace-${++charts}-`;
  protected readonly picked = signal<number | null>(null);
  protected readonly at = computed(() => Math.min(this.picked() ?? Infinity, this.values().length - 1));
  protected readonly size = signal<{ width: number; height: number } | null>(null);
  protected readonly bottom = computed(() => (this.size()?.height ?? 0) - BOTTOM);

  protected readonly x = computed(() => {
    const step = ((this.size()?.width ?? 0) - 2 * SIDE) / Math.max(1, this.days() - 1);
    return (i: number) => +(SIDE + i * step).toFixed(1);
  });
  protected readonly y = computed(() => {
    const top = Math.max(1, this.plan() ?? 0, this.values().at(-1) ?? 0, ...(this.compare() ?? [])) * 1.02;
    const height = this.bottom() - TOP;
    return (v: number) => +(this.bottom() - (Math.max(0, v) / top) * height).toFixed(1);
  });
  /** The dashed line, over the whole month. */
  protected readonly even = computed(() => {
    const plan = this.plan();
    return plan === null
      ? (this.compare()?.slice(0, this.days()) ?? null)
      : Array.from({ length: this.days() }, (_, i) => (plan * (i + 1)) / this.days());
  });
  /** An even pace is named over its first third, another month at its end. */
  protected readonly name = computed(() => {
    const line = this.even()!;
    const i = this.plan() === null ? line.length - 1 : Math.round(this.days() * 0.27);
    const lift = this.plan() === null ? 7 : 22;
    return { x: this.x()(i), y: this.y()(line[i]!) - lift };
  });
  protected readonly ticks = computed(() => {
    const last = this.days();
    return [1, 10, 20, last].map((day) => ({
      day,
      label: day === last ? `${day} ${this.month()}` : `${day}`,
      anchor: day === 1 ? 'start' : day === last ? 'end' : 'middle',
    }));
  });

  constructor() {
    const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const plot = el.querySelector('.plot')!;
      const watch = new ResizeObserver(() =>
        this.size.set({ width: plot.clientWidth, height: plot.clientHeight }),
      );
      watch.observe(plot);
      destroy.onDestroy(() => watch.disconnect());
    });
  }

  protected path(list: number[]) {
    return 'M' + list.map((v, i) => `${this.x()(i)} ${this.y()(v)}`).join('L');
  }

  protected point(e: PointerEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const share = (e.clientX - box.left - SIDE) / (box.width - 2 * SIDE);
    this.pick(Math.round(share * (this.days() - 1)));
  }
  private pick(i: number) {
    this.picked.set(Math.max(0, Math.min(this.values().length - 1, i)));
  }

  /** A lifted finger leaves the day to be read; a mouse takes it along. */
  protected leave(e: PointerEvent) {
    if (e.pointerType !== 'touch') this.picked.set(null);
  }

  protected key(e: KeyboardEvent) {
    if (e.key === 'Escape') this.picked.set(null);
    const to: Record<string, number | undefined> = {
      ArrowLeft: this.at() - 1,
      ArrowDown: this.at() - 1,
      ArrowRight: this.at() + 1,
      ArrowUp: this.at() + 1,
      Home: 0,
      End: this.values().length - 1,
    };
    const next = to[e.key];
    if (next === undefined) return;
    e.preventDefault();
    this.pick(next);
  }
}

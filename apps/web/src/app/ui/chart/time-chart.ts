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
import { money, shortDay, short } from '../format';
import { between, nearest, ticks, timeTicks } from './geometry';

export interface ChartMarker {
  date: string;
  kind: 'buy' | 'sell';
  text: string;
}

interface Bubble {
  x: number;
  y: number;
  kind: 'buy' | 'sell' | 'both';
  count: number;
}

const TOP = 14;
const BOTTOM = 26;
/** Room for half a marker at both ends of the line. */
const SIDE = 12;

/**
 * Daily series against a reference: zero (default) or a second series. Green where the series is above
 * the reference, red where below. Pointer, touch and arrow keys move the readout.
 */
@Component({
  selector: 'ui-time-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.neutral]': 'neutral()' },
  template: `
    <div
      class="plot"
      role="slider"
      tabindex="0"
      [style.height.px]="height()"
      [attr.aria-label]="label()"
      aria-valuemin="0"
      [attr.aria-valuemax]="dates().length - 1"
      [attr.aria-valuenow]="active() ?? dates().length - 1"
      [attr.aria-valuetext]="spoken()"
      (pointermove)="point($event)"
      (pointerdown)="point($event)"
      (pointerleave)="hover.set(null)"
      (keydown)="key($event)"
      (blur)="hover.set(null)"
    >
      @if (width() && dates().length) {
        <svg [attr.width]="width()" [attr.height]="height()" aria-hidden="true">
          @for (t of yTicks(); track t.value) {
            <line
              class="grid"
              [class.zero]="t.value === 0"
              [attr.x1]="left()"
              [attr.x2]="width()"
              [attr.y1]="t.y"
              [attr.y2]="t.y"
            />
            <text [attr.x]="left() - 8" [attr.y]="t.y + 4" text-anchor="end">{{ t.label }}</text>
          }
          @for (t of xTicks(); track t.t) {
            <text [attr.x]="t.x" [attr.y]="height() - 6" text-anchor="middle">{{ t.label }}</text>
          }
          <path class="fill up" [attr.d]="areas().above" />
          <path class="fill down" [attr.d]="areas().below" />
          @if (comparePath(); as c) {
            <path class="compare" [attr.d]="c" />
          }
          @if (reference() || forecastFrom()) {
            @if (reference()) {
              <path class="reference" [attr.d]="referencePath()" />
            }
            <path class="line ink" [attr.d]="linePath()" />
            @if (forecastPath(); as f) {
              <path class="line ink forecast" [attr.d]="f" />
            }
          } @else {
            <path class="line up" [attr.d]="areas().aboveLine" />
            <path class="line down" [attr.d]="areas().belowLine" />
          }
          @for (b of bubbles(); track b.x) {
            <g [attr.transform]="'translate(' + b.x + ' ' + b.y + ')'" [class]="'marker ' + b.kind">
              <circle [attr.r]="b.count > 1 ? 9 : 6" />
              @if (b.count > 1) {
                <text y="4" text-anchor="middle">{{ b.count }}</text>
              }
            </g>
          }
          @if (cursor(); as c) {
            <line
              class="cross"
              [attr.x1]="c.x"
              [attr.x2]="c.x"
              [attr.y1]="top"
              [attr.y2]="height() - bottom"
            />
            <circle class="dot" [attr.cx]="c.x" [attr.cy]="c.y" r="5" />
          }
        </svg>
        @if (cursor(); as c) {
          <div class="tip" [class.flip]="c.x > width() / 2" [style.left.px]="c.x">
            <span class="meta">{{ c.date }}</span>
            @for (r of c.rows; track r.label) {
              <span class="pair"
                ><strong [class.up]="r.tone > 0" [class.down]="r.tone < 0">{{ r.value }}</strong>
                {{ r.label }}</span
              >
            }
            @for (m of c.markers; track $index) {
              <span class="event"><i [class]="m.kind"></i>{{ m.text }}</span>
            }
          </div>
        }
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .plot {
      position: relative;
      border-radius: 8px;
      touch-action: pan-y;
      cursor: crosshair;
    }
    svg {
      display: block;
      overflow: visible;
    }
    text {
      fill: var(--text-2);
      font-size: 0.8125rem;
      font-variant-numeric: tabular-nums;
    }
    .grid {
      stroke: var(--sunk);
    }
    .grid.zero {
      stroke: var(--control);
    }
    .fill.up {
      fill: var(--ok);
      fill-opacity: 0.14;
    }
    .fill.down {
      fill: var(--err);
      fill-opacity: 0.14;
    }
    :host(.neutral) .fill {
      fill: var(--text);
      fill-opacity: 0.06;
    }
    :host(.neutral) .line.up,
    :host(.neutral) .line.down {
      stroke: var(--text);
    }
    .line,
    .reference {
      fill: none;
      stroke-width: 2;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .line.up {
      stroke: var(--ok);
    }
    .line.down {
      stroke: var(--err);
    }
    .line.ink {
      stroke: var(--text);
    }
    .line.forecast {
      stroke-dasharray: 1 5;
      stroke-width: 2.5;
    }
    .compare {
      fill: none;
      stroke: var(--text);
      stroke-width: 1.5;
      stroke-dasharray: 6 4;
      stroke-linejoin: round;
    }
    .reference {
      stroke: var(--text-2);
      stroke-dasharray: 5 4;
      stroke-width: 1.5;
    }
    .marker circle {
      fill: var(--action);
      stroke: var(--card);
      stroke-width: 2;
    }
    .marker.sell circle {
      fill: var(--card);
      stroke: var(--action);
    }
    .marker text {
      fill: #fff;
      font-size: 0.6875rem;
      font-weight: 600;
    }
    .marker.sell text {
      fill: var(--action);
    }
    .cross {
      stroke: var(--control);
    }
    .dot {
      fill: var(--text);
      stroke: var(--card);
      stroke-width: 2;
    }
    .tip {
      position: absolute;
      top: 4px;
      z-index: 2;
      display: flex;
      flex-direction: column;
      gap: 2px;
      width: max-content;
      max-width: 240px;
      margin-left: 14px;
      padding: 10px 12px;
      border: 1px solid var(--line);
      border-radius: 10px;
      background: var(--card);
      box-shadow: 0 6px 20px rgb(19 22 28 / 0.12);
      font-size: 0.875rem;
      line-height: 1.4;
      pointer-events: none;
    }
    .tip.flip {
      margin-left: -14px;
      transform: translateX(-100%);
    }
    .tip .meta {
      font-size: 0.8125rem;
    }
    .pair {
      color: var(--text-2);
    }
    .pair strong {
      color: var(--text);
    }
    .pair strong.up {
      color: var(--ok);
    }
    .pair strong.down {
      color: var(--err);
    }
    .event {
      display: flex;
      align-items: baseline;
      gap: 6px;
    }
    .event i {
      flex: none;
      width: 9px;
      height: 9px;
      border: 2px solid var(--action);
      border-radius: 99px;
      background: var(--action);
    }
    .event i.sell {
      background: var(--card);
    }
  `,
})
export class TimeChart {
  readonly label = input.required<string>();
  readonly dates = input.required<string[]>();
  readonly values = input.required<number[]>();
  readonly name = input('');
  /** Second series to compare with; without it the reference is zero. */
  readonly reference = input<number[] | null>(null);
  readonly referenceName = input('');
  /** Another series drawn as a dashed line over the colours, e.g. the market; it moves no fill. */
  readonly compare = input<number[] | null>(null);
  readonly compareName = input('');
  readonly markers = input<ChartMarker[]>([]);
  readonly height = input(320);
  readonly format = input<(x: number) => string>((x) => money(x, { digits: 0, sign: true }));
  readonly axis = input<(x: number) => string>(short);
  /** Extra line in the readout, computed for the pointed day. */
  readonly extra = input<((i: number) => { label: string; value: string; tone?: number }[]) | null>(null);
  /** No green and red: for amounts that are neither a gain nor a loss, like a loan balance. */
  readonly neutral = input(false);
  /** Values after this day are a forecast: dotted, with no colour. */
  readonly forecastFrom = input<string | null>(null);

  protected readonly top = TOP;
  protected readonly bottom = BOTTOM;
  protected readonly width = signal(0);
  protected readonly hover = signal<number | null>(null);
  protected readonly active = computed(() => {
    const h = this.hover();
    return h === null ? null : Math.min(h, this.dates().length - 1);
  });

  private readonly times = computed(() => this.dates().map((d) => Date.parse(d)));

  private readonly domain = computed(() => {
    const ref = this.reference();
    let min = ref ? Infinity : 0;
    let max = ref ? -Infinity : 0;
    const lists = [this.values(), ...(ref ? [ref] : []), ...(this.compare() ? [this.compare()!] : [])];
    for (const list of lists) {
      for (const v of list) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!Number.isFinite(min)) return [0, 1];
    if (min === max) return [min - 1, max + 1];
    const pad = (max - min) * 0.06;
    return [min === 0 ? 0 : min - pad, max === 0 ? 0 : max + pad];
  });

  private readonly tickValues = computed(() =>
    ticks(this.domain()[0], this.domain()[1], this.height() < 200 ? 3 : 5),
  );

  protected readonly left = computed(
    () => 14 + 7.2 * Math.max(3, ...this.tickValues().map((t) => this.axis()(t).length)),
  );

  private readonly x = computed(() => {
    const t = this.times();
    const [a, b] = [t[0], t[t.length - 1]];
    const w = this.width() - this.left() - 2 * SIDE;
    return (v: number) => this.left() + SIDE + (b > a ? ((v - a) / (b - a)) * w : w / 2);
  });
  private readonly y = computed(() => {
    const [min, max] = this.domain();
    const h = this.height() - TOP - BOTTOM;
    return (v: number) => TOP + (1 - (v - min) / (max - min)) * h;
  });

  protected readonly yTicks = computed(() =>
    this.tickValues().map((value) => ({ value, y: this.y()(value), label: this.axis()(value) })),
  );
  protected readonly xTicks = computed(() => {
    const t = this.times();
    return timeTicks(t[0], t[t.length - 1], Math.max(3, Math.floor((this.width() - this.left()) / 80)))
      .map((k) => ({ ...k, x: this.x()(k.t) }))
      .filter((k) => k.x > this.left() + 12 && k.x < this.width() - 14);
  });

  private readonly samples = computed(() => {
    const ref = this.reference();
    const x = this.x();
    const y = this.y();
    const zero = y(0);
    return this.values().map((v, i) => ({ x: x(this.times()[i]), a: y(v), b: ref ? y(ref[i]) : zero }));
  });
  protected readonly areas = computed(() => between(this.samples()));
  /** Index of the first forecast value; the length of the series when there is none. */
  private readonly split = computed(() => {
    const from = this.forecastFrom();
    const i = from ? this.dates().findIndex((d) => d > from) : -1;
    return i < 0 ? this.dates().length : Math.max(1, i);
  });
  private path(list: { x: number; a: number }[]) {
    return 'M' + list.map((p) => `${p.x.toFixed(1)} ${p.a.toFixed(1)}`).join('L');
  }
  protected readonly linePath = computed(() => this.path(this.samples().slice(0, this.split())));
  protected readonly forecastPath = computed(() =>
    this.split() < this.samples().length ? this.path(this.samples().slice(this.split() - 1)) : null,
  );
  protected readonly referencePath = computed(
    () =>
      'M' +
      this.samples()
        .map((p) => `${p.x.toFixed(1)} ${p.b.toFixed(1)}`)
        .join('L'),
  );

  protected readonly comparePath = computed(() => {
    const c = this.compare();
    if (!c?.length) return null;
    const x = this.x();
    const y = this.y();
    return 'M' + c.map((v, i) => `${x(this.times()[i]).toFixed(1)} ${y(v).toFixed(1)}`).join('L');
  });

  private readonly placed = computed(() => {
    const first = this.dates()[0];
    const end = this.dates()[this.dates().length - 1];
    return this.markers()
      .filter((m) => m.date >= first && m.date <= end)
      .map((m) => ({ ...m, i: nearest(this.times(), Date.parse(m.date)) }));
  });

  /** Markers closer than their own size join into one with a count. */
  protected readonly bubbles = computed(() => {
    const out: Bubble[] = [];
    for (const m of this.placed()) {
      const s = this.samples()[m.i];
      const last = out[out.length - 1];
      if (last && s.x - last.x < 18) {
        last.count++;
        if (last.kind !== m.kind) last.kind = 'both';
      } else out.push({ x: s.x, y: s.a, kind: m.kind, count: 1 });
    }
    return out;
  });

  protected readonly cursor = computed(() => {
    const i = this.active();
    if (i === null || !this.width()) return null;
    const s = this.samples()[i];
    const v = this.values()[i];
    const ref = this.reference();
    const near = this.placed().filter((m) => Math.abs(this.samples()[m.i].x - s.x) <= 9);
    return {
      x: s.x,
      y: s.a,
      date: shortDay(this.dates()[i]),
      rows: [
        { label: this.name(), value: this.format()(v), tone: ref || this.neutral() ? 0 : v },
        ...(ref ? [{ label: this.referenceName(), value: this.format()(ref[i]), tone: 0 }] : []),
        ...(this.compare()
          ? [{ label: this.compareName(), value: this.format()(this.compare()![i]), tone: 0 }]
          : []),
        ...(this.extra()?.(i) ?? []).map((r) => ({ tone: 0, ...r })),
      ],
      markers: near
        .slice(0, 5)
        .map((m) => (m.i === i ? m : { ...m, text: `${shortDay(m.date)}. ${m.text}` })),
    };
  });

  protected readonly spoken = computed(() => {
    const i = this.active() ?? this.dates().length - 1;
    if (i < 0) return '';
    const events = this.placed()
      .filter((m) => m.i === i)
      .map((m) => m.text);
    return [shortDay(this.dates()[i]), `${this.name()} ${this.format()(this.values()[i])}`, ...events].join(
      ', ',
    );
  });

  constructor() {
    const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const watch = new ResizeObserver(([e]) => this.width.set(Math.floor(e.contentRect.width)));
      watch.observe(el);
      destroy.onDestroy(() => watch.disconnect());
    });
  }

  protected point(e: PointerEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const t = this.times();
    if (!t.length) return;
    const w = this.width() - this.left() - 2 * SIDE;
    const share = (e.clientX - box.left - this.left() - SIDE) / w;
    this.hover.set(nearest(t, t[0] + share * (t[t.length - 1] - t[0])));
  }

  protected key(e: KeyboardEvent) {
    const n = this.dates().length;
    const at = this.active() ?? n - 1;
    const jump = Math.max(1, Math.round(n / 20));
    const events = this.placed().map((m) => m.i);
    const to: Record<string, number | undefined> = {
      ArrowLeft: at - 1,
      ArrowRight: at + 1,
      ArrowDown: at - jump,
      ArrowUp: at + jump,
      Home: 0,
      End: n - 1,
      PageDown: events.filter((i) => i < at).pop(),
      PageUp: events.find((i) => i > at),
    };
    if (e.key === 'Escape') this.hover.set(null);
    if (to[e.key] === undefined) return;
    e.preventDefault();
    this.hover.set(Math.max(0, Math.min(n - 1, to[e.key]!)));
  }
}

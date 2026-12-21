import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { money, quantity, day, short } from '../format';
import { tr } from '../../core/i18n';
import { Readout, type ReadoutData, type ReadoutMark } from './readout';
import { between, nearest, ticks, timeTicks } from './geometry';

export type MarkerKind = 'buy' | 'sell' | 'in' | 'out';
/** These stand on the middle line of the strip, the other two hang from it. */
const UP: readonly MarkerKind[] = ['buy', 'in'];

export interface ChartMarker {
  date: string;
  /** A purchase or a sale; money paid into the account or taken out. */
  kind: MarkerKind;
  text: string;
  /** Money of the trade; gives its bar in the strip a height. */
  amount?: number;
  /** For the readout, where trades of one share on one day become one row: `ABC`, 15 and `PLN`. */
  name?: string;
  quantity?: number;
  currency?: string;
}

let charts = 0;
/** Rows of trades in the readout; the rest is told by their number. */
const MARKS = 3;

/** One row for all trades of the same kind in the same share. */
function readoutMarks(list: ChartMarker[]): ReadoutMark[] {
  const rows = new Map<string, ChartMarker>();
  for (const m of list) {
    const key = m.quantity === undefined ? `${rows.size}` : `${m.kind}|${m.name}|${m.currency}`;
    const row = rows.get(key);
    rows.set(
      key,
      row
        ? {
            ...row,
            amount: (row.amount ?? 0) + (m.amount ?? 0),
            quantity: (row.quantity ?? 0) + (m.quantity ?? 0),
          }
        : m,
    );
  }
  return [...rows.values()].map((m) => ({
    kind: m.kind,
    sign: UP.includes(m.kind) ? '+' : '−',
    name: m.name ?? m.text,
    detail: m.quantity === undefined ? '' : tr('ui.pieces', { quantity: quantity(m.quantity) }),
    value: m.amount === undefined ? '' : money(m.amount, { digits: 0, currency: m.currency }),
  }));
}

const TOP = 12;
const BOTTOM = 26;
/** Room beside the line, so its ends are not cut. */
const SIDE = 4;
/** The strip of trades under the plot and the width of one of its bars. */
const STRIP = 46;
const SLOT = 6;

/**
 * One thin line of daily values: green above zero and red below it, or in the accent when it is `neutral` or
 * has a second series to compare with. The scale stands on the right with the last value marked on it; trades
 * are bars in a strip below, purchases up and sales down, so they never cover the line. Pointer, touch and arrow keys
 * move the readout; a click or Enter pins it, larger and with every trade of its days, until it is closed.
 */
@Component({
  selector: 'ui-time-chart',
  imports: [Readout],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.neutral]': 'neutral()' },
  template: `
    <div class="frame">
      <div
        #plot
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
        (click)="choose()"
        (pointerleave)="leave($event)"
        (keydown)="key($event)"
        (blur)="hover.set(null)"
      >
        @if (width() && dates().length) {
          <svg [attr.width]="width()" [attr.height]="height()" aria-hidden="true">
            <defs>
              @for (g of fades(); track g.id) {
                <linearGradient
                  [attr.id]="g.id"
                  gradientUnits="userSpaceOnUse"
                  x1="0"
                  x2="0"
                  [attr.y1]="g.from"
                  [attr.y2]="g.to"
                >
                  <stop [class]="g.tone" [attr.stop-opacity]="g.strong" />
                  <stop [class]="g.tone" offset="1" [attr.stop-opacity]="g.weak" />
                </linearGradient>
              }
            </defs>
            @for (t of yTicks(); track t.value) {
              <line
                class="grid"
                [class.zero]="t.value === 0"
                x1="0"
                [attr.x2]="plotRight()"
                [attr.y1]="t.y"
                [attr.y2]="t.y"
              />
              @if (!t.covered) {
                <text [attr.x]="plotRight() + 10" [attr.y]="t.y + 4">{{ t.label }}</text>
              }
            }
            @for (t of xTicks(); track t.t) {
              <text [attr.x]="t.x" [attr.y]="height() - 6" text-anchor="middle">{{ t.label }}</text>
            }
            <path class="fill" [attr.fill]="'url(#' + fades()[0].id + ')'" [attr.d]="areas().above" />
            <path class="fill" [attr.fill]="'url(#' + fades()[1].id + ')'" [attr.d]="areas().below" />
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
            @if (strip().length) {
              <line class="strip" x1="0" [attr.x2]="plotRight()" [attr.y1]="middle()" [attr.y2]="middle()" />
            }
            @for (b of strip(); track $index) {
              <rect
                [class]="'trade ' + b.kind"
                [attr.x]="b.x"
                [attr.y]="b.y"
                [attr.width]="b.width"
                [attr.height]="b.height"
                rx="1.5"
              />
            }
            @if (last(); as e) {
              <g [class]="'end ' + e.tone">
                <circle [attr.cx]="e.x" [attr.cy]="e.y" r="4" />
                @if (!bare()) {
                  <rect
                    [attr.x]="plotRight() + 4"
                    [attr.y]="e.y - 11"
                    [attr.width]="e.width"
                    height="22"
                    rx="6"
                  />
                  <text class="tag" [attr.x]="plotRight() + 10" [attr.y]="e.y + 4">{{ e.label }}</text>
                }
              </g>
            }
            @if (cursor(); as c) {
              <line
                class="cross"
                [attr.x1]="c.x"
                [attr.x2]="c.x"
                [attr.y1]="top"
                [attr.y2]="height() - bottom()"
              />
              <circle class="dot" [attr.cx]="c.x" [attr.cy]="c.y" r="5" />
            }
          </svg>
        }
      </div>
      @if (!narrow() && !bare() && cursor(); as c) {
        <ui-readout
          class="tip"
          [class.flip]="c.x > width() / 2"
          [style.left.px]="c.x"
          [data]="c.data"
          [pinned]="pinned() !== null"
          (closed)="unpin()"
        />
      }
    </div>
    <!-- On a phone it stands under the chart, where it covers neither the line nor the finger. -->
    @if (narrow() && !bare() && cursor(); as c) {
      <ui-readout class="below" [data]="c.data" [pinned]="pinned() !== null" (closed)="unpin()" />
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .frame {
      position: relative;
    }
    .plot {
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
    .grid {
      stroke: var(--sunk);
    }
    .grid.zero {
      stroke: var(--context);
    }
    .up {
      --tone: var(--up);
    }
    .down {
      --tone: var(--err);
    }
    .ink {
      --tone: var(--accent);
    }
    :host(.neutral) .line {
      --tone: var(--accent);
    }
    stop {
      stop-color: var(--tone);
    }
    .line {
      fill: none;
      stroke: var(--tone);
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .line.forecast {
      stroke-dasharray: 1 5;
      stroke-width: 2;
    }
    .compare,
    .reference {
      fill: none;
      stroke: var(--context);
      stroke-width: 1.5;
      stroke-linejoin: round;
    }
    .end circle {
      fill: var(--tone);
      stroke: var(--card);
      stroke-width: 1.5;
    }
    .end rect {
      fill: var(--tone);
    }
    .end .tag {
      fill: #fff;
      font-weight: 500;
    }
    .strip {
      stroke: var(--line);
    }
    .buy {
      --mark: var(--buy);
    }
    .sell {
      --mark: var(--sell);
    }
    .in {
      --mark: var(--text);
    }
    .out {
      --mark: var(--context);
    }
    .trade {
      fill: var(--mark);
    }
    .cross {
      stroke: var(--context);
      stroke-dasharray: 3 3;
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
      width: max-content;
      max-width: 300px;
      margin-left: 14px;
    }
    .tip.flip {
      margin-left: -14px;
      transform: translateX(-100%);
    }
    .below {
      margin-top: 8px;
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
  /** Only the line, for a small preview: no scale, no dates, no trades. */
  readonly bare = input(false);
  /** Values after this day are a forecast: dotted, with no colour. */
  readonly forecastFrom = input<string | null>(null);

  private readonly uid = `chart-${++charts}`;
  protected readonly top = TOP;
  protected readonly bottom = computed(() => (this.bare() ? 4 : BOTTOM));
  private readonly stripRoom = computed(() => (this.markers().length && !this.bare() ? STRIP + 8 : 0));
  protected readonly width = signal(0);
  protected readonly narrow = computed(() => this.width() < 480);
  protected readonly hover = signal<number | null>(null);
  /** The day whose readout stays; other data let it go. */
  protected readonly pinned = linkedSignal<unknown, number | null>({
    source: () => this.dates(),
    computation: () => null,
  });
  private readonly plot = viewChild.required<ElementRef<HTMLElement>>('plot');
  protected readonly active = computed(() => {
    const h = this.pinned() ?? this.hover();
    return h === null ? null : Math.min(h, this.dates().length - 1);
  });

  private readonly times = computed(() => this.dates().map((d) => Date.parse(d)));

  private readonly domain = computed(() => {
    const ref = this.reference();
    let min = Infinity;
    let max = -Infinity;
    const lists = [this.values(), ...(ref ? [ref] : []), ...(this.compare() ? [this.compare()!] : [])];
    for (const list of lists) {
      for (const v of list) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!Number.isFinite(min)) return [0, 1];
    // Zero stays on the scale unless the line is far from it; then its own moves would be flattened.
    if (!ref && (this.neutral() || min < (max - min) * 1.5)) min = Math.min(0, min);
    if (!ref && (this.neutral() || -max < (max - min) * 1.5)) max = Math.max(0, max);
    if (min === max) return [min - 1, max + 1];
    const pad = (max - min) * 0.06;
    return [min === 0 ? 0 : min - pad, max === 0 ? 0 : max + pad];
  });

  private readonly tickValues = computed(() =>
    ticks(this.domain()[0], this.domain()[1], this.height() < 200 ? 3 : 5),
  );

  private readonly tag = computed(() => {
    const v = this.values().at(-1);
    return v === undefined ? '' : this.axis()(v);
  });
  /** Where the plot ends and the scale begins. */
  protected readonly plotRight = computed(() =>
    this.bare()
      ? this.width()
      : this.width() -
        20 -
        6.8 * Math.max(3, this.tag().length, ...this.tickValues().map((t) => this.axis()(t).length)),
  );

  private readonly x = computed(() => {
    const t = this.times();
    const [a, b] = [t[0], t[t.length - 1]];
    const w = this.plotRight() - 2 * SIDE;
    return (v: number) => SIDE + (b > a ? ((v - a) / (b - a)) * w : w / 2);
  });
  private readonly y = computed(() => {
    const [min, max] = this.domain();
    const h = this.height() - TOP - this.bottom() - this.stripRoom();
    return (v: number) => TOP + (1 - (v - min) / (max - min)) * h;
  });

  protected readonly yTicks = computed(() => {
    if (this.bare()) return [];
    const end = this.last()?.y;
    return this.tickValues().map((value) => {
      const y = this.y()(value);
      return { value, y, label: this.axis()(value), covered: end !== undefined && Math.abs(end - y) < 17 };
    });
  });
  protected readonly xTicks = computed(() => {
    if (this.bare()) return [];
    const t = this.times();
    return timeTicks(t[0], t[t.length - 1], Math.max(3, Math.floor(this.plotRight() / 90)))
      .map((k) => ({ ...k, x: this.x()(k.t) }))
      .filter((k) => k.x > 14 && k.x < this.plotRight() - 10);
  });

  /** Height of zero, kept within the plot. */
  private readonly floor = computed(() => {
    const low = this.height() - this.bottom() - this.stripRoom();
    return Math.min(low, Math.max(TOP, this.y()(0)));
  });
  private readonly samples = computed(() => {
    const ref = this.reference();
    const x = this.x();
    const y = this.y();
    // Off the scale zero is the edge of the plot, so the fill still ends inside it.
    const zero = this.floor();
    return this.values().map((v, i) => ({ x: x(this.times()[i]), a: y(v), b: ref ? y(ref[i]) : zero }));
  });
  protected readonly areas = computed(() => between(this.samples()));
  /** The fill fades from the line towards zero; between two series it is even. */
  protected readonly fades = computed(() => {
    const zero = this.reference() ? null : this.floor();
    const ink = this.neutral();
    const even = zero === null;
    const from = zero ?? 0;
    return [
      {
        id: `${this.uid}-up`,
        tone: ink ? 'ink' : 'up',
        from: TOP,
        to: from,
        strong: even ? 0.08 : 0.22,
        weak: even ? 0.08 : 0,
      },
      {
        id: `${this.uid}-down`,
        tone: ink ? 'ink' : 'down',
        from: this.height() - this.bottom() - this.stripRoom(),
        to: from,
        strong: even ? 0.08 : 0.22,
        weak: even ? 0.08 : 0,
      },
    ];
  });
  /** Where the series stands now; a forecast has no such point. */
  protected readonly last = computed(() => {
    const p = this.samples().at(-1);
    const v = this.values().at(-1);
    if (!p || v === undefined || this.forecastFrom()) return null;
    const plain = this.neutral() || this.reference();
    const label = this.tag();
    return {
      x: p.x,
      y: p.a,
      tone: plain ? 'ink' : v >= 0 ? 'up' : 'down',
      label,
      width: 12 + 6.8 * label.length,
    };
  });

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

  protected readonly middle = computed(() => this.height() - BOTTOM - STRIP / 2);
  /** Money of the trades in slots of equal width, purchases above the middle and sales below it. */
  protected readonly strip = computed(() => {
    if (!this.stripRoom()) return [];
    const slots = new Map<string, { at: number; kind: MarkerKind; sum: number }>();
    for (const m of this.placed()) {
      const at = Math.floor(this.samples()[m.i].x / SLOT);
      const key = `${at}-${m.kind}`;
      const slot = slots.get(key) ?? { at, kind: m.kind, sum: 0 };
      slot.sum += m.amount ?? 1;
      slots.set(key, slot);
    }
    const all = [...slots.values()];
    const most = Math.max(...all.map((x) => x.sum));
    const middle = this.middle();
    return all.map(({ at, kind, sum }) => {
      const height = Math.max(4, Math.sqrt(sum / most) * (STRIP / 2 - 1));
      const y = UP.includes(kind) ? middle - height : middle;
      return { kind, x: at * SLOT, y, width: SLOT - 1, height };
    });
  });

  /** Marks of the pointed day; without any, those of the days its bar in the strip stands for. */
  private near(i: number) {
    const own = this.placed().filter((m) => m.i === i);
    if (own.length) return own;
    const slot = Math.floor(this.samples()[i].x / SLOT);
    return this.placed().filter((m) => Math.floor(this.samples()[m.i].x / SLOT) === slot);
  }

  protected readonly cursor = computed(() => {
    const i = this.active();
    if (i === null || !this.width()) return null;
    const s = this.samples()[i];
    const v = this.values()[i];
    const ref = this.reference();
    const near = this.stripRoom() ? this.near(i) : [];
    const days = near.map((m) => m.date).sort();
    const [first, last] = [days[0], days.at(-1)];
    const marks = readoutMarks(near);
    const data: ReadoutData = {
      title: day(this.dates()[i]),
      head: { label: this.name(), value: this.format()(v), tone: ref || this.neutral() ? 0 : v },
      rows: [
        ...(ref ? [{ label: this.referenceName(), value: this.format()(ref[i]) }] : []),
        ...(this.compare() ? [{ label: this.compareName(), value: this.format()(this.compare()![i]) }] : []),
        ...(this.extra()?.(i) ?? []),
      ],
      marks: this.pinned() === null ? marks.slice(0, MARKS) : marks,
      marksTitle:
        near.length && !near.some((m) => m.i === i)
          ? first === last
            ? day(first!)
            : `${day(first!)} – ${day(last!)}`
          : undefined,
      more:
        this.pinned() === null && marks.length > MARKS
          ? tr('ui.andMore', { count: marks.length - MARKS })
          : undefined,
    };
    return { x: s.x, y: s.a, data };
  });

  protected readonly spoken = computed(() => {
    const i = this.active() ?? this.dates().length - 1;
    if (i < 0) return '';
    const events = this.placed()
      .filter((m) => m.i === i)
      .map((m) => m.text);
    return [day(this.dates()[i]), `${this.name()} ${this.format()(this.values()[i])}`, ...events].join(', ');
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
    const share = (e.clientX - box.left - SIDE) / (this.plotRight() - 2 * SIDE);
    this.hover.set(nearest(t, t[0] + share * (t[t.length - 1] - t[0])));
  }

  /** A lifted finger leaves the readout to be read; a mouse takes it along. */
  protected leave(e: PointerEvent) {
    if (e.pointerType !== 'touch') this.hover.set(null);
  }

  /** The pointed day takes the pin, also from another one. */
  protected choose() {
    if (!this.bare()) this.pinned.set(this.hover() ?? this.active());
  }

  protected unpin() {
    this.pinned.set(null);
    this.hover.set(null);
    this.plot().nativeElement.focus({ preventScroll: true });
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
    if (e.key === 'Escape') {
      // Only the readout goes away, not the window around the chart.
      if (this.pinned() !== null) e.stopPropagation();
      this.pinned.set(null);
      this.hover.set(null);
    }
    if (e.key === 'Enter') this.choose();
    if (to[e.key] === undefined) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(n - 1, to[e.key]!));
    this.hover.set(next);
    // The keys take the pinned readout along.
    if (this.pinned() !== null) this.pinned.set(next);
  }
}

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
import { money, short } from '../format';
import { Readout, type ReadoutData } from './readout';
import { allZero, barDomain, labelsThatFit } from './geometry';
import { tr } from '../../core/i18n';

export interface Segment {
  /** In the readout and the legend: `odsetki`. */
  name: string;
  value: number;
  tone: 'ink' | 'soft' | 'muted';
}

export interface Bar {
  /** Under the bar, short: `sty`, `2025`. */
  label: string;
  /** In the readout, whole: `styczeń 2026`. */
  name: string;
  /** Null when there is no data: an empty slot, never a zero. */
  value: number | null;
  /** Lower part drawn dark inside an outlined bar, e.g. spending inside income. */
  part?: number | null;
  /** The bar floats from here, for the steps of a breakdown. */
  base?: number;
  /** Still going on: hatched. */
  pending?: boolean;
  /** `up` and `down` are for a gain and a loss. */
  tone?: 'ink' | 'soft' | 'muted' | 'up' | 'down';
  /** Short text above the bar. */
  text?: string;
  /** Parts drawn one on another from the bottom; `value` is their sum. */
  stack?: Segment[];
  /** Not there yet, e.g. a forecast: paler in its own colours. Say it in `name` too. */
  faded?: boolean;
  /** The same thing a year (or a period) before, drawn as a muted bar beside it; name it `previousName`. */
  previous?: number | null;
}

/** Room for the values beside the plot, `--gutter`, and a letter of a label, in pixels. */
const GUTTER = 58;
const LETTER = 8;

/**
 * Bars that start at zero, in columns of equal width. Pointer, touch and arrow keys move the readout.
 * When every value is zero or missing,
 * a sentence stands in place of the chart and its legend. Give `part` to draw an outlined whole with a dark part inside; name both with `valueName` and `partName`.
 * Give `previous` to draw a muted bar before each one, e.g. the year before.
 * Give `stack` to draw the parts of each bar one on another; the readout lists them and the sum.
 */
@Component({
  selector: 'ui-bar-chart',
  imports: [Readout],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.many]': 'bars().length > 8',
    '[class.twin]': 'twin()',
    '[class.empty]': 'blank()',
  },
  template: `
    @if (blank()) {
      <p class="meta">{{ emptyText() }}</p>
    } @else {
      <div
        class="plot"
        role="slider"
        tabindex="0"
        [style.height.px]="height()"
        [attr.aria-label]="label()"
        aria-valuemin="0"
        [attr.aria-valuemax]="bars().length - 1"
        [attr.aria-valuenow]="active() ?? bars().length - 1"
        [attr.aria-valuetext]="spoken()"
        (keydown)="key($event)"
        (pointerleave)="hover.set(null)"
        (blur)="hover.set(null)"
      >
        <div class="area">
          @for (t of yTicks(); track t.value) {
            <span class="tick" [class.zero]="t.value === 0" [style.top.%]="t.top" aria-hidden="true"
              ><span>{{ t.label }}</span></span
            >
          }
          <div class="cols" aria-hidden="true">
            @for (s of shapes(); track $index) {
              <div
                class="col"
                [class.on]="active() === $index"
                (pointerenter)="hover.set($index)"
                (pointerdown)="hover.set($index)"
              >
                @if (s.previous; as p) {
                  <span class="previous" [style.top.%]="p.top" [style.bottom.%]="p.bottom"></span>
                }
                @if (s.bar && s.stack.length) {
                  @for (g of s.stack; track $index) {
                    <span
                      [class]="'bar seg ' + g.tone"
                      [class.top]="$last"
                      [class.faded]="s.faded"
                      [style.top.%]="g.top"
                      [style.bottom.%]="g.bottom"
                    ></span>
                  }
                  @if (s.text) {
                    <span class="text num" [style.bottom.%]="100 - s.bar.top">{{ s.text }}</span>
                  }
                } @else if (s.bar; as b) {
                  <span
                    class="bar"
                    [class]="'bar ' + s.tone"
                    [class.outline]="s.part"
                    [class.pending]="s.pending"
                    [style.top.%]="b.top"
                    [style.bottom.%]="b.bottom"
                  ></span>
                  @if (s.part; as p) {
                    <span
                      class="part"
                      [class.pending]="s.pending"
                      [style.top.%]="p.top"
                      [style.bottom.%]="p.bottom"
                    ></span>
                  }
                  @if (s.text) {
                    <span class="text num" [style.bottom.%]="100 - b.top">{{ s.text }}</span>
                  }
                } @else {
                  <span class="none" [style.top.%]="zero()"></span>
                }
              </div>
            }
          </div>
          @if (tip(); as t) {
            <ui-readout
              class="tip"
              [class.flip]="t.flip"
              [style.left.%]="t.left"
              [data]="t.data"
              aria-hidden="true"
            />
          }
        </div>
      </div>
      <div class="x" aria-hidden="true">
        @for (b of bars(); track $index) {
          <span [class.on]="active() === $index">
            @if (labelled().has($index)) {
              <span>{{ b.label }}</span>
            }
          </span>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      container-type: inline-size;
      --gutter: 58px;
    }
    .plot {
      position: relative;
      border-radius: var(--radius-s);
      touch-action: pan-y;
    }
    .area {
      position: absolute;
      inset: 22px 0 0 var(--gutter);
    }
    .tick {
      position: absolute;
      left: 0;
      right: 0;
      border-top: 1px solid var(--sunk);
    }
    .tick.zero {
      border-top: 1px solid var(--field);
      z-index: 1;
    }
    .tick span {
      position: absolute;
      right: calc(100% + 8px);
      transform: translateY(-50%);
      color: var(--text-2);
      font-size: var(--type-xs);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .cols {
      position: absolute;
      inset: 0;
      display: flex;
    }
    .col {
      position: relative;
      flex: 1 1 0;
      min-width: 0;
    }
    .col.on {
      background: var(--accent-soft);
      border-radius: var(--radius) var(--radius) 0 0;
    }
    .bar,
    .part,
    .none {
      position: absolute;
      left: 50%;
      width: min(44px, 72%);
      transform: translateX(-50%);
    }
    .bar {
      border-radius: var(--radius-xs) var(--radius-xs) 0 0;
      background: var(--accent);
    }
    .bar.seg {
      border-radius: 0;
      background: var(--accent);
    }
    .bar.seg.top {
      border-radius: var(--radius-xs) var(--radius-xs) 0 0;
    }
    .bar.faded {
      background: color-mix(in srgb, var(--accent) 48%, #fff);
    }
    .bar.up {
      background: var(--up);
    }
    .bar.down {
      border-radius: 0 0 var(--radius-xs) var(--radius-xs);
      background: var(--err);
    }
    .bar.soft {
      background: var(--accent-2);
    }
    .bar.muted {
      background: color-mix(in srgb, var(--accent-2) 42%, #fff);
    }
    .bar.soft.faded {
      background: color-mix(in srgb, var(--accent-2) 60%, #fff);
    }
    .bar.muted.faded {
      background: color-mix(in srgb, var(--accent-2) 18%, #fff);
    }
    .bar.outline {
      border: 1px solid color-mix(in srgb, var(--accent) 30%, #fff);
      border-bottom: 0;
      background: var(--accent-soft);
    }
    .bar.outline.pending {
      border-style: dashed;
    }
    .part {
      border-radius: var(--radius-xs) var(--radius-xs) 0 0;
      background: var(--accent);
    }
    .bar.pending:not(.outline),
    .part.pending {
      background: repeating-linear-gradient(135deg, var(--accent) 0 4px, var(--accent-2) 4px 8px);
    }
    :host(.twin) .bar,
    :host(.twin) .none {
      left: calc(50% + 1px);
      width: min(20px, 36%);
      transform: none;
    }
    .previous {
      position: absolute;
      right: calc(50% + 1px);
      width: min(20px, 36%);
      border-radius: var(--radius-s) var(--radius-s) 0 0;
      background: color-mix(in srgb, var(--accent-2) 42%, #fff);
    }
    .none {
      height: 0;
      border-top: 2px dashed var(--context);
    }
    .text {
      position: absolute;
      left: 0;
      right: 0;
      margin-bottom: 4px;
      color: var(--text);
      font-size: var(--type-m);
      font-weight: 500;
      text-align: center;
      white-space: nowrap;
    }
    .x {
      display: flex;
      margin: 6px 0 0 var(--gutter);
    }
    .x > span {
      display: flex;
      justify-content: center;
      flex: 1 1 0;
      min-width: 0;
      color: var(--text-2);
      font-size: var(--type-s);
      text-align: center;
      white-space: nowrap;
    }
    .x > span.on {
      color: var(--text);
    }
    @container (max-width: 380px) {
      .text {
        left: -6px;
        right: -6px;
        font-size: min(var(--type-xs), 4vw);
        letter-spacing: var(--tight);
      }
    }
    @container (max-width: 560px) {
      :host(.many) .text {
        display: none;
      }
    }
    .tip {
      position: absolute;
      top: -14px;
      z-index: 2;
      width: max-content;
      max-width: 260px;
      margin-left: 18px;
    }
    .tip.flip {
      margin-left: -18px;
      transform: translateX(-100%);
    }
    @media (max-width: 480px) {
      .tip {
        min-width: 0;
        max-width: 190px;
      }
    }
  `,
})
export class BarChart {
  readonly label = input.required<string>();
  readonly bars = input.required<Bar[]>();
  readonly height = input(240);
  readonly format = input<(x: number) => string>((x) => money(x, { digits: 0 }));
  readonly axis = input<(x: number) => string>(short);
  readonly valueName = input('');
  readonly partName = input('');
  /** Name of the outlined rest above the part, e.g. "saved". */
  readonly restName = input('');
  readonly previousName = input(tr('ui.earlier'));

  /** Said instead of a chart in which every value is zero or missing. */
  readonly emptyText = input(tr('ui.nothingInChart'));
  protected readonly blank = computed(() =>
    allZero(
      this.bars().flatMap((b) => [b.value, b.part, b.previous, ...(b.stack ?? []).map((g) => g.value)]),
    ),
  );

  private readonly width = signal(0);
  /** The labels under the bars that fit side by side; the others are told by the readout. */
  protected readonly labelled = computed(() => {
    const bars = this.bars();
    const longest = Math.max(0, ...bars.map((b) => b.label.length));
    return labelsThatFit(bars.length, (this.width() - GUTTER) / (bars.length || 1), longest * LETTER);
  });
  protected readonly twin = computed(() => this.bars().some((b) => b.previous !== undefined));

  protected readonly hover = signal<number | null>(null);
  protected readonly active = computed(() => {
    const h = this.hover();
    return h === null ? null : Math.min(h, this.bars().length - 1);
  });

  private readonly domain = computed(() =>
    barDomain(
      this.bars().flatMap((b) => [
        ...(b.value === null ? [] : [b.base ?? 0, (b.base ?? 0) + b.value]),
        ...(b.value === null || b.part == null ? [] : [b.part]),
        ...(b.previous == null ? [] : [0, b.previous]),
      ]),
    ),
  );
  private readonly y = computed(() => {
    const { min, max } = this.domain();
    return (v: number) => ((max - v) / (max - min)) * 100;
  });
  protected readonly zero = computed(() => this.y()(0));
  protected readonly yTicks = computed(() =>
    this.domain().ticks.map((value) => ({ value, top: this.y()(value), label: this.axis()(value) })),
  );

  protected readonly shapes = computed(() => {
    const y = this.y();
    const span = (a: number, b: number) => ({ top: y(Math.max(a, b)), bottom: 100 - y(Math.min(a, b)) });
    return this.bars().map((b) => {
      const from = b.base ?? 0;
      let at = from;
      const stack = (b.stack ?? [])
        .filter((g) => g.value)
        .map((g) => ({ tone: g.tone, ...span(at, (at += g.value)) }));
      return {
        stack,
        faded: !!b.faded,
        bar: b.value === null ? null : span(from, from + b.value),
        part: b.value === null || b.part == null ? null : span(0, b.part),
        previous: b.previous == null ? null : span(0, b.previous),
        tone: b.tone ?? 'ink',
        pending: !!b.pending,
        text: b.text ?? '',
      };
    });
  });

  constructor() {
    const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const watch = new ResizeObserver(([e]) => this.width.set(e!.contentRect.width));
      watch.observe(el);
      destroy.onDestroy(() => watch.disconnect());
    });
  }

  private rows(b: Bar) {
    const f = this.format();
    const before = b.previous == null ? [] : [{ label: this.previousName(), value: f(b.previous) }];
    if (b.value === null)
      return [{ label: before.length ? this.valueName() : '', value: tr('common.noData') }, ...before];
    if (b.stack)
      return [
        ...b.stack.filter((g) => g.value).map((g) => ({ label: g.name, value: f(g.value) })),
        { label: this.valueName(), value: f(b.value) },
      ];
    if (b.part == null) return [{ label: this.valueName(), value: f(b.value) }, ...before];
    return [
      { label: this.valueName(), value: f(b.value) },
      { label: this.partName(), value: f(b.part) },
      ...(this.restName() ? [{ label: this.restName(), value: f(b.value - b.part) }] : []),
    ];
  }

  /** The whole bar large, its parts under it; with parts the total comes last in `rows`. */
  private readout(b: Bar): ReadoutData {
    const all = this.rows(b);
    const head = b.stack ? all.at(-1)! : all[0];
    return {
      title: b.name + (b.pending ? tr('ui.inProgress') : ''),
      head,
      rows: all.filter((r) => r !== head),
      marks: [],
    };
  }

  protected readonly tip = computed(() => {
    const i = this.active();
    if (i === null) return null;
    const b = this.bars()[i];
    const left = ((i + 0.5) / this.bars().length) * 100;
    return {
      left,
      flip: left > 50,
      data: this.readout(b),
    };
  });

  protected readonly spoken = computed(() => {
    const i = this.active() ?? this.bars().length - 1;
    const b = this.bars()[i];
    if (!b) return '';
    const rows = this.rows(b).map((r) => (r.label ? `${r.label} ${r.value}` : r.value));
    return [b.name + (b.pending ? tr('ui.inProgress') : ''), ...rows].join(', ');
  });

  protected key(e: KeyboardEvent) {
    const n = this.bars().length;
    const at = this.active() ?? n - 1;
    const to: Record<string, number> = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: n - 1 };
    if (e.key === 'Escape') this.hover.set(null);
    if (to[e.key] === undefined) return;
    e.preventDefault();
    this.hover.set(Math.max(0, Math.min(n - 1, to[e.key])));
  }
}

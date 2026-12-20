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
import { TranslocoPipe } from '@jsverse/transloco';
import { money } from '../format';
import { ribbons } from './geometry';

export interface FlowItem {
  name: string;
  value: number;
  /** What was kept: in the green of a gain. */
  kept?: boolean;
}

const GAP = 6;
/** Height of the flow where both sides meet. */
const FLOW = 240;
const NODE = 6;
/** Height of a label of two lines. */
const LABEL = 38;

/** Money from where it came (left) to where it went (right), as ribbons as thick as the amounts. Two lists say the same to a screen reader. */
@Component({
  selector: 'ui-sankey',
  imports: [TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="visually-hidden" role="group" [attr.aria-label]="label()">
      <ul [attr.aria-label]="'ui.flowIn' | transloco">
        @for (x of sources(); track $index) {
          <li>{{ x.name }}: {{ format()(x.value) }}</li>
        }
      </ul>
      <ul [attr.aria-label]="'ui.flowOut' | transloco">
        @for (x of uses(); track $index) {
          <li>{{ x.name }}: {{ format()(x.value) }}</li>
        }
      </ul>
    </div>
    <div class="plot" aria-hidden="true" [style.height.px]="height()">
      <svg [attr.width]="width()" [attr.height]="height()">
        @for (r of shapes(); track r.key) {
          <path [class]="'ribbon ' + r.tone" [attr.d]="r.path" />
          <rect
            [class]="'node ' + r.tone"
            [attr.x]="r.x"
            [attr.y]="r.y"
            [attr.width]="node"
            [attr.height]="r.h"
            rx="2"
          />
        }
        @if (shapes().length) {
          <rect
            class="node middle"
            [attr.x]="width() / 2 - node / 2"
            [attr.y]="middle()[0]"
            [attr.width]="node"
            [attr.height]="middle()[1]"
            rx="2"
          />
        }
      </svg>
      @for (r of shapes(); track r.key) {
        <span [class]="'name ' + r.side" [style.top.px]="r.label"
          ><span [title]="r.name">{{ r.name }}</span
          ><strong class="num">{{ r.amount }}</strong></span
        >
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
    }
    svg {
      display: block;
    }
    .ribbon {
      fill: color-mix(in srgb, var(--accent-2) 38%, transparent);
    }
    .ribbon.in {
      fill: color-mix(in srgb, var(--context) 26%, transparent);
    }
    .ribbon.kept {
      fill: color-mix(in srgb, var(--up) 24%, transparent);
    }
    .node {
      fill: var(--accent);
    }
    .node.in,
    .node.middle {
      fill: var(--text);
    }
    .node.kept {
      fill: var(--up);
    }
    .name {
      position: absolute;
      display: flex;
      flex-direction: column;
      max-width: 34%;
      transform: translateY(-50%);
      font-size: var(--type-s);
      line-height: 1.25;
    }
    .name span {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .left {
      left: 14px;
    }
    .right {
      right: 14px;
      text-align: right;
    }
  `,
})
export class Sankey {
  readonly label = input.required<string>();
  readonly sources = input.required<FlowItem[]>();
  readonly uses = input.required<FlowItem[]>();
  readonly format = input<(x: number) => string>((x) => money(x, { digits: 0 }));
  protected readonly node = NODE;
  protected readonly width = signal(0);
  private readonly sides = computed(() => {
    const sum = (list: FlowItem[]) => list.reduce((s, x) => s + Math.max(0, x.value), 0);
    const total = Math.max(sum(this.sources()), sum(this.uses()));
    const at = (list: FlowItem[]) =>
      ribbons(
        list.map((x) => x.value),
        total,
        FLOW,
        { slot: LABEL, gap: GAP },
      );
    return { left: at(this.sources()), right: at(this.uses()) };
  });
  protected readonly height = computed(() => Math.max(FLOW, this.sides().left.size, this.sides().right.size));
  protected readonly middle = computed(() => [(this.height() - FLOW) / 2, FLOW] as const);
  protected readonly shapes = computed(() => {
    const w = this.width();
    if (!w) return [];
    const half = w / 2;
    const down = (this.height() - FLOW) / 2;
    const f = (n: number) => n.toFixed(1);
    const draw = (side: 'left' | 'right', items: FlowItem[]) => {
      const { size, items: list } = this.sides()[side];
      const out = (this.height() - size) / 2;
      const [x0, x1] = side === 'left' ? [NODE, half - NODE / 2] : [w - NODE, half + NODE / 2];
      const c = f((x0 + x1) / 2);
      return list.map((r) => {
        const item = items[r.index]!;
        const [a, b] = r.outer.map((y) => y + out) as [number, number];
        const [p, q] = r.inner.map((y) => y + down) as [number, number];
        return {
          key: side + r.index,
          side,
          name: item.name,
          amount: this.format()(item.value),
          tone: item.kept ? 'kept' : side === 'left' ? 'in' : 'out',
          x: side === 'left' ? 0 : w - NODE,
          y: a,
          h: Math.max(2, b - a),
          label: (a + b) / 2,
          path:
            `M${f(x0)} ${f(a)}C${c} ${f(a)} ${c} ${f(p)} ${f(x1)} ${f(p)}` +
            `L${f(x1)} ${f(q)}C${c} ${f(q)} ${c} ${f(b)} ${f(x0)} ${f(b)}Z`,
        };
      });
    };
    return [...draw('left', this.sources()), ...draw('right', this.uses())];
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const size = new ResizeObserver(([e]) => this.width.set(Math.floor(e!.contentRect.width)));
      size.observe(host);
      destroy.onDestroy(() => size.disconnect());
    });
  }
}

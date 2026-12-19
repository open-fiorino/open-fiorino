import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export interface LegendItem {
  kind:
    | 'line'
    | 'dash'
    | 'dotted'
    | 'above'
    | 'below'
    | 'buy'
    | 'sell'
    | 'in'
    | 'out'
    | 'bar'
    | 'outline'
    | 'hatched'
    | 'muted'
    | 'soft'
    | 'faded'
    | 'mark';
  label: string;
}

/** Key under a chart. List only what the chart really shows. */
@Component({
  selector: 'ui-legend',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (i of items(); track i.label) {
      <span><i [class]="i.kind"></i>{{ i.label }}</span>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 20px;
      color: var(--text-2);
      font-size: var(--type-m);
    }
    span {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .above,
    .below {
      width: 14px;
      height: 10px;
      border-radius: 3px;
      background: var(--up);
    }
    .below {
      background: var(--err);
    }
    .line,
    .dash,
    .dotted {
      width: 18px;
      border-top: 3px solid var(--accent);
      border-radius: 2px;
    }
    .dash {
      border-top: 2px solid var(--context);
    }
    .dotted {
      border-top: 2px dotted var(--accent);
    }
    /* A bar standing on the line, or hanging from it, as under the chart. */
    .buy,
    .sell,
    .in,
    .out {
      width: 5px;
      height: 10px;
      background: var(--mark);
    }
    .buy,
    .in {
      margin-bottom: 6px;
      border-radius: 1.5px 1.5px 0 0;
    }
    .sell,
    .out {
      margin-top: 6px;
      border-radius: 0 0 1.5px 1.5px;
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
    .bar,
    .outline,
    .hatched,
    .muted,
    .soft,
    .faded {
      width: 12px;
      height: 12px;
      border-radius: var(--radius-xs);
      background: var(--accent);
    }
    .outline {
      border: 1.5px solid color-mix(in srgb, var(--accent) 45%, #fff);
      background: var(--accent-soft);
    }
    .muted {
      background: color-mix(in srgb, var(--accent-2) 42%, #fff);
    }
    .soft {
      background: var(--accent-2);
    }
    .faded {
      background: repeating-linear-gradient(135deg, transparent 0 3px, rgb(255 255 255 / 0.6) 3px 6px)
        var(--accent);
    }
    .hatched {
      background: repeating-linear-gradient(135deg, var(--accent) 0 3px, var(--accent-2) 3px 6px);
    }
    .mark {
      width: 4px;
      height: 14px;
      border-radius: 2px;
      background: var(--text);
    }
  `,
})
export class Legend {
  readonly items = input.required<LegendItem[]>();
}

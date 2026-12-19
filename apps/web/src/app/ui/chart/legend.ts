import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export interface LegendItem {
  kind:
    | 'line'
    | 'dash'
    | 'dotted'
    | 'above'
    | 'below'
    | 'filled'
    | 'hollow'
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
      font-size: 0.875rem;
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
      background: var(--ok);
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
      border-top: 2px dashed var(--text-2);
    }
    .dotted {
      border-top: 2px dotted var(--accent);
    }
    .filled,
    .hollow {
      width: 11px;
      height: 11px;
      border: 2.5px solid var(--text);
      border-radius: 99px;
      background: var(--text);
    }
    .hollow {
      background: var(--card);
    }
    .bar,
    .outline,
    .hatched,
    .muted,
    .soft,
    .faded {
      width: 12px;
      height: 12px;
      border-radius: 4px;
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

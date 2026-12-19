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
      border-top: 2px solid var(--text);
    }
    .dash {
      border-top: 2px dashed var(--text-2);
    }
    .dotted {
      border-top: 2px dotted var(--text);
    }
    .filled,
    .hollow {
      width: 11px;
      height: 11px;
      border: 2px solid var(--action);
      border-radius: 99px;
      background: var(--action);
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
      border-radius: 3px;
      background: var(--text);
    }
    .outline {
      border: 1.5px solid var(--control);
      background: var(--card);
    }
    .muted {
      background: var(--context);
    }
    .soft {
      background: var(--text-2);
    }
    .faded {
      background: repeating-linear-gradient(135deg, transparent 0 3px, rgb(255 255 255 / 0.6) 3px 6px)
        var(--text);
    }
    .hatched {
      background: repeating-linear-gradient(135deg, var(--text) 0 2px, var(--context) 2px 5px);
    }
    .mark {
      width: 4px;
      height: 14px;
      border-radius: 2px;
      background: var(--context);
    }
  `,
})
export class Legend {
  readonly items = input.required<LegendItem[]>();
}

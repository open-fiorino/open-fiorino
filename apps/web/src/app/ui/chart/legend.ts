import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export interface LegendItem {
  kind: 'line' | 'dash' | 'above' | 'below' | 'filled' | 'hollow';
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
    .dash {
      width: 18px;
      border-top: 2px solid var(--text);
    }
    .dash {
      border-top: 2px dashed var(--text-2);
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
  `,
})
export class Legend {
  readonly items = input.required<LegendItem[]>();
}

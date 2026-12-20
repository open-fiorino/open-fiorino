import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Icon, type IconName } from '../../ui';

export interface Point {
  icon: IconName;
  text: string;
}
/** A few short things to know, each with an icon. */
@Component({
  selector: 'app-points',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul>
      @for (p of points(); track p.text) {
        <li><ui-icon [name]="p.icon" [size]="24" />{{ p.text }}</li>
      }
    </ul>
  `,
  styles: `
    ul {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: flex;
      align-items: center;
      gap: 12px;
      line-height: 1.35;
      overflow-wrap: anywhere;
    }
    ui-icon {
      flex: none;
      color: var(--context);
    }
  `,
})
export class Points {
  readonly points = input.required<Point[]>();
}

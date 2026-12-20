import { booleanAttribute, ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Scene, type SceneName } from './scene';

/**
 * What to do when there is no data yet: a picture, a title, a sentence. Actions go inside. Large when the whole
 * screen is empty, in the accent of the place; `small` and grey for one card or section among others.
 */
@Component({
  selector: 'ui-empty',
  imports: [Scene],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.small]': 'small()' },
  template: `
    <ui-scene [name]="scene()" [size]="small() ? 88 : 160" />
    <h2>{{ heading() }}</h2>
    @if (text()) {
      <p>{{ text() }}</p>
    }
    <div class="actions"><ng-content /></div>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
      padding: 40px 16px;
      text-align: center;
    }
    ui-scene {
      color: var(--accent);
    }
    p {
      max-width: 52ch;
      color: var(--text-2);
    }
    :host(.small) {
      gap: 6px;
      padding: 16px;
    }
    :host(.small) ui-scene {
      color: var(--context);
    }
    :host(.small) h2 {
      font-size: var(--type-base);
      font-weight: 500;
      letter-spacing: 0;
    }
    :host(.small) p {
      font-size: var(--type-m);
    }
    .actions:empty {
      display: none;
    }
    .actions {
      margin-top: 8px;
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 10px;
    }
  `,
})
export class Empty {
  readonly heading = input.required<string>();
  readonly text = input('');
  readonly small = input(false, { transform: booleanAttribute });
  readonly scene = input.required<SceneName>();
}

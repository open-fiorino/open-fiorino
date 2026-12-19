import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Art, type ArtName } from './art';
import { Icon, type IconName } from './icon';

const ART: Partial<Record<IconName, ArtName>> = {
  envelope: 'saving',
  jar: 'saving',
  scale: 'saving',
  chart: 'investing',
  home: 'debts',
  receipt: 'debts',
  import: 'import',
  dashboard: 'home',
};

/** What to do when a view has no data yet. Actions go inside. */
@Component({
  selector: 'ui-empty',
  imports: [Art, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (art(); as a) {
      <ui-art [name]="a" />
    } @else {
      <span class="mark"><ui-icon [name]="icon()" [size]="26" /></span>
    }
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
    .mark {
      display: inline-flex;
      padding: 14px;
      border-radius: var(--radius-s);
      background: var(--accent-soft);
      color: var(--accent);
    }
    p {
      max-width: 52ch;
      color: var(--text-2);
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
  readonly icon = input<IconName>('info');
  protected readonly art = computed(() => ART[this.icon()]);
}

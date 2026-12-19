import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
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

/**
 * What to do when there is no data yet. Actions go inside. Large with a picture when the whole screen is empty;
 * `small` and grey for one card or section among others: a short title, one sentence at most, a secondary button.
 */
@Component({
  selector: 'ui-empty',
  imports: [Art, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.small]': 'small()' },
  template: `
    @if (small()) {
      <span class="mark"><ui-icon [name]="icon()" [size]="20" /></span>
    } @else if (art(); as a) {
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
    :host(.small) {
      gap: 6px;
      padding: 16px;
    }
    :host(.small) .mark {
      padding: 9px;
      border: 1px solid var(--line);
      border-radius: var(--round);
      background: none;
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
  readonly icon = input<IconName>('info');
  protected readonly art = computed(() => ART[this.icon()]);
}

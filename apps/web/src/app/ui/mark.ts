import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { envelopeColor } from './envelope';
import { Icon, type IconName } from './icon';

/**
 * A small tile with an icon in the colour of an envelope (grey without one), standing before the name of a category.
 * Without an icon it is an empty dashed square: nothing chosen yet.
 */
@Component({
  selector: 'ui-mark',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (icon(); as name) {
    <ui-icon [name]="name" [size]="small() ? 14 : 18" />
  }`,
  host: {
    '[class.empty]': '!icon()',
    '[attr.data-icon]': 'icon()',
    '[class.small]': 'small()',
    '[style.--c]': 'tone()',
    'aria-hidden': 'true',
  },
  styles: `
    :host {
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 32px;
      height: 32px;
      border-radius: var(--radius-s);
      background: color-mix(in srgb, var(--c) 17%, var(--card));
      color: color-mix(in srgb, var(--c) 62%, var(--text));
    }
    :host(.small) {
      width: 24px;
      height: 24px;
      border-radius: var(--radius-xs);
    }
    :host(.empty) {
      background: none;
      border: 1.5px dashed var(--control);
    }
  `,
})
export class Mark {
  readonly icon = input<IconName | null>(null);
  /** A place on the list of eight colours of envelopes; null for grey. */
  readonly color = input<number | null>(null);
  readonly small = input(false);
  protected readonly tone = computed(() => envelopeColor(this.color()));
}

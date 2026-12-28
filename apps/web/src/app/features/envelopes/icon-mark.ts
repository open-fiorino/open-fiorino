import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { envelopeColor, envelopeDark, Icon, type IconName } from '../../ui';

/** The icon of an envelope on a square of its colour, for lists and windows. */
@Component({
  selector: 'app-icon-mark',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[style.--c]': 'tone()', '[style.--d]': 'dark()' },
  template: `<ui-icon [name]="icon()" [size]="22" />`,
  styles: `
    :host {
      display: grid;
      flex: none;
      place-items: center;
      width: 40px;
      height: 40px;
      border-radius: var(--radius);
      background: color-mix(in srgb, var(--c) 17%, #fff);
      color: var(--d);
    }
  `,
})
export class IconMark {
  readonly icon = input.required<IconName>();
  /** A place on the list of colours, or a colour of its own for jars and the money to distribute. */
  readonly color = input<number | string | null>(null);
  protected readonly tone = computed(() => {
    const c = this.color();
    return typeof c === 'string' ? c : envelopeColor(c);
  });
  protected readonly dark = computed(() => {
    const c = this.color();
    return typeof c === 'string' ? `color-mix(in srgb, ${c} 68%, var(--text))` : envelopeDark(c);
  });
}

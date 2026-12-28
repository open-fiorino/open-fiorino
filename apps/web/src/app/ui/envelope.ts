import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon, type IconName } from './icon';

const GREY = { '': 'var(--context)', '-light': 'var(--context-light)', '-dark': 'var(--text-2)' };
const tone = (n: number | null | undefined, kind: keyof typeof GREY) =>
  n === null || n === undefined ? GREY[kind] : `var(--env-${n}${kind})`;

/** The colour of an envelope by its place on the list of eight; grey for spending in none. */
export const envelopeColor = (n: number | null | undefined) => tone(n, '');
/** Its light tone, where its gradients start. */
export const envelopeLight = (n: number | null | undefined) => tone(n, '-light');
/** Its dark tone, for icons on white or on a pale tint of it. */
export const envelopeDark = (n: number | null | undefined) => tone(n, '-dark');

/**
 * An envelope as a tile: white, with a flap of its colour, its icon on a seal at the tip, its name and what is left,
 * with a bar of what is left. Goes inside a button or a link. A state is told in words (`note`), the colour only
 * repeats it; `tiny` leaves the words to the row it stands in.
 */
@Component({
  selector: 'ui-envelope',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[style.--c]': 'tone()',
    '[style.--g]': 'light()',
    '[style.--d]': 'dark()',
    '[class.over]': 'over()',
    '[class.loose]': 'loose()',
    '[class.small]': 'small()',
    '[class.tiny]': 'tiny()',
  },
  template: `
    @if (!loose()) {
      <span class="flap" aria-hidden="true"></span>
    }
    <span class="seal"><ui-icon [name]="icon()" [size]="tiny() ? 16 : small() ? 18 : 22" /></span>
    @if (!tiny()) {
      <span class="name">{{ name() }}</span>
      <strong class="num">{{ value() }}</strong>
      <span class="note num">{{ note() }}</span>
    }
    @if (level() !== null) {
      <span class="level" aria-hidden="true"><i [style.width.%]="share()"></i></span>
    }
  `,
  styles: `
    :host {
      position: relative;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      align-items: center;
      height: 100%;
      min-width: 0;
      padding: 0 12px 14px;
      overflow: hidden;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      color: var(--text);
      line-height: 1.4;
      text-align: center;
      --flap: 58px;
    }
    .flap {
      position: absolute;
      inset: 0 0 auto;
      height: var(--flap);
      background: linear-gradient(to bottom right, var(--g), var(--c));
      clip-path: polygon(0 0, 100% 0, 100% 18%, 57% 92%, 50% 99%, 43% 92%, 0 18%);
      transform-origin: top;
    }
    .seal {
      position: relative;
      display: grid;
      flex: none;
      place-items: center;
      width: 48px;
      height: 48px;
      margin-top: 26px;
      border-radius: var(--round);
      background: var(--card);
      box-shadow:
        0 0 0 1px color-mix(in srgb, var(--c) 30%, #fff),
        0 3px 8px -2px rgb(6 27 49 / 0.22);
      color: var(--d);
    }
    .name {
      max-width: 100%;
      margin-top: 8px;
      overflow-wrap: anywhere;
      font-size: var(--type-m);
      font-weight: 500;
    }
    strong {
      font-size: var(--type-xl);
      line-height: 1.3;
      white-space: nowrap;
    }
    .note {
      color: var(--text-2);
      font-size: var(--type-s);
    }
    .level {
      flex: none;
      width: 100%;
      height: 8px;
      margin-top: 9px;
      overflow: hidden;
      border-radius: var(--radius-xs);
      background: color-mix(in srgb, var(--c) 18%, #fff);
    }
    .level i {
      display: block;
      height: 100%;
      border-radius: var(--radius-xs);
      background: linear-gradient(135deg, var(--g), var(--c));
    }
    :host(.over) {
      border-color: var(--err);
    }
    :host(.over) strong,
    :host(.over) .note {
      color: var(--err);
    }
    :host(.over) .level {
      background: color-mix(in srgb, var(--err) 20%, #fff);
    }
    :host(.over) .level i {
      background: var(--err);
    }
    :host(.loose) {
      border: 1.5px dashed var(--context);
    }
    :host(.loose) .note {
      color: var(--text);
      text-decoration: underline;
      text-decoration-color: var(--control);
      text-underline-offset: 3px;
    }
    /* Five or eight in a row of a card: the amount first, the words for screen readers only. */
    :host(.small) {
      padding: 0 2px 8px;
      --flap: 32px;
    }
    :host(.small) .seal {
      width: 32px;
      height: 32px;
      margin-top: 12px;
    }
    :host(.small) .name {
      order: 1;
      margin: 0;
      overflow: hidden;
      font-size: var(--type-xs);
      font-weight: 400;
      line-height: 1.25;
      letter-spacing: -0.025em;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    :host(.small) strong {
      margin-top: 4px;
      font-size: var(--type-m);
    }
    :host(.small) .note {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    :host(.small) .level {
      order: 2;
      width: calc(100% - 8px);
      height: 5px;
      margin-top: 6px;
    }
    /* A mark beside a row of a list, without words: they stand in the row. */
    :host(.tiny) {
      width: 48px;
      height: 52px;
      padding: 0;
      border-radius: var(--radius-s);
      --flap: 27px;
    }
    :host(.tiny) .seal {
      width: 27px;
      height: 27px;
      margin-top: 11px;
    }
    :host(.tiny) .level {
      position: absolute;
      inset: auto 0 0;
      width: auto;
      height: 5px;
      margin: 0;
      border-radius: 0;
    }
    :host(.tiny) .level i {
      border-radius: 0;
    }
    @media (min-width: 961px) {
      :host(.small) {
        padding: 0 6px 12px;
        --flap: 42px;
      }
      :host(.small) .seal {
        width: 40px;
        height: 40px;
        margin-top: 16px;
      }
      :host(.small) strong {
        font-size: var(--type-l);
      }
      :host(.small) .name {
        font-size: var(--type-s);
      }
      :host(.small) .level {
        height: 6px;
        margin-top: 8px;
      }
    }
    @media (prefers-reduced-motion: no-preference) {
      .flap {
        transition: transform 0.2s;
      }
      :host-context(:is(button, a):hover) .flap {
        transform: scaleY(1.07);
      }
      .level i {
        transition: width 0.3s;
      }
    }
  `,
})
export class Envelope {
  readonly name = input.required<string>();
  readonly value = input.required<string>();
  /** The words under the amount: what it is left of, or that it is too much. */
  readonly note = input.required<string>();
  readonly icon = input.required<IconName>();
  readonly color = input<number | null>(null);
  /** Share still left, 0 to 1; null draws no level. */
  readonly level = input<number | null>(null);
  readonly over = input(false);
  /** One of many in a card. */
  readonly small = input(false);
  /** Only the seal and the level, beside a row that says the rest. */
  readonly tiny = input(false, { transform: booleanAttribute });
  /** Not an envelope: spending in none. */
  readonly loose = input(false);
  protected readonly tone = computed(() => envelopeColor(this.color()));
  protected readonly light = computed(() => envelopeLight(this.color()));
  protected readonly dark = computed(() => envelopeDark(this.color()));
  protected readonly share = computed(() =>
    this.over() ? 100 : Math.max(0, Math.min(1, this.level() ?? 0)) * 100,
  );
}

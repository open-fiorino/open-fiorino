import { booleanAttribute, ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon, type IconName } from './icon';

/** The colour of an envelope by its place on the list of eight; grey for spending in none. */
export const envelopeColor = (n: number | null | undefined) =>
  n === null || n === undefined ? 'var(--context)' : `var(--env-${n})`;

/**
 * An envelope as a tile: a flap, its icon on the seal, its name and what is left, with a level at the bottom. Goes
 * inside a button or a link. A state is told in words (`note`), the colour only repeats it; `tiny` leaves the words to
 * the row it stands in.
 */
@Component({
  selector: 'ui-envelope',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[style.--c]': 'tone()',
    '[class.over]': 'over()',
    '[class.loose]': 'loose()',
    '[class.small]': 'small()',
    '[class.tiny]': 'tiny()',
  },
  template: `
    <span class="seal"><ui-icon [name]="icon()" [size]="small() || tiny() ? 18 : 22" /></span>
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
      gap: 1px;
      height: 100%;
      min-width: 0;
      padding: 22px 8px 18px;
      overflow: hidden;
      border: 1px solid var(--edge);
      border-radius: var(--radius);
      color: var(--text);
      line-height: 1.45;
      text-align: center;
      --edge: color-mix(in srgb, var(--c) 42%, #fff);
      --flap: linear-gradient(
        to bottom right,
        transparent calc(50% - 0.8px),
        var(--edge) calc(50% - 0.4px),
        var(--edge) calc(50% + 0.4px),
        transparent calc(50% + 0.8px)
      );
      --flap-2: linear-gradient(
        to bottom left,
        transparent calc(50% - 0.8px),
        var(--edge) calc(50% - 0.4px),
        var(--edge) calc(50% + 0.4px),
        transparent calc(50% + 0.8px)
      );
      background:
        var(--flap) 0 0 / 50% 46px no-repeat,
        var(--flap-2) 100% 0 / 50% 46px no-repeat,
        color-mix(in srgb, var(--c) 20%, #fff);
    }
    :host-context(:is(button, a):hover) {
      background-color: color-mix(in srgb, var(--c) 28%, #fff);
    }
    .seal {
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border: 1px solid var(--edge);
      border-radius: var(--round);
      background: var(--card);
      color: color-mix(in srgb, var(--c) 68%, var(--text));
    }
    .name {
      max-width: 100%;
      margin-top: 6px;
      overflow-wrap: anywhere;
      font-size: var(--type-m);
      font-weight: 500;
    }
    strong {
      font-size: var(--type-l);
      white-space: nowrap;
    }
    .note {
      color: color-mix(in srgb, var(--text) 78%, var(--c));
      font-size: var(--type-s);
    }
    .level {
      position: absolute;
      inset: auto 0 0;
      height: 6px;
      background: color-mix(in srgb, var(--c) 30%, #fff);
    }
    .level i {
      display: block;
      height: 100%;
      background: var(--c);
    }
    :host(.over) {
      border-color: var(--err);
    }
    :host(.over) strong,
    :host(.over) .note {
      color: var(--err);
    }
    :host(.over) .level i {
      background: var(--err);
    }
    :host(.loose) {
      border-style: dashed;
      border-color: var(--context);
      background: var(--card);
    }
    :host(.loose) .note {
      color: var(--text);
      text-decoration: underline;
      text-decoration-color: var(--control);
      text-underline-offset: 3px;
    }
    /* Five or eight in a row of a card: the amount first, the words for screen readers only. */
    :host(.small) {
      padding: 9px 3px 14px;
      background-size:
        50% 26px,
        50% 26px,
        auto;
    }
    :host(.small) .seal {
      width: 32px;
      height: 32px;
    }
    :host(.small) .name {
      order: 1;
      margin: 0;
      font-size: var(--type-xs);
      font-weight: 400;
      line-height: 1.25;
      hyphens: auto;
    }
    :host(.small) strong {
      margin-top: 5px;
      font-size: var(--type-m);
      line-height: 1.3;
    }
    :host(.small) .note {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    :host(.small) .level {
      height: 5px;
    }
    /* A mark beside a row of a list, without words: they stand in the row. */
    :host(.tiny) {
      justify-content: center;
      width: 48px;
      height: 52px;
      padding: 0 0 4px;
      border-radius: var(--radius-s);
      background-size:
        50% 22px,
        50% 22px,
        auto;
    }
    :host(.tiny) .seal {
      width: 28px;
      height: 28px;
    }
    :host(.tiny) .level {
      height: 5px;
    }
    @media (min-width: 961px) {
      :host(.small) {
        padding: 14px 6px 18px;
        background-size:
          50% 36px,
          50% 36px,
          auto;
      }
      :host(.small) .seal {
        width: 38px;
        height: 38px;
        margin-top: 4px;
      }
      :host(.small) strong {
        font-size: var(--type-l);
      }
      :host(.small) .name {
        font-size: var(--type-s);
      }
    }
    @media (prefers-reduced-motion: no-preference) {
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
  protected readonly share = computed(() =>
    this.over() ? 100 : Math.max(0, Math.min(1, this.level() ?? 0)) * 100,
  );
}

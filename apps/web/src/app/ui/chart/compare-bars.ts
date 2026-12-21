import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { money } from '../format';
import { Icon, type IconName } from '../icon';
import { tr } from '../../core/i18n';

export interface CompareRow {
  name: string;
  /** Drawn before the name. */
  icon?: IconName;
  value: number;
  /** The same thing earlier; null when it is not known. */
  previous: number | null;
  /** Short text beside the value, e.g. the change. */
  note?: string;
  /** A colour of its own, such as that of an envelope. */
  color?: string;
}

/** Horizontal bars from zero with a mark where each one stood before. Every number is also text. */
@Component({
  selector: 'ui-compare-bars',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul [attr.aria-label]="label()">
      @for (r of shown(); track r.name) {
        <li>
          <span class="name">
            @if (r.icon) {
              <ui-icon [name]="r.icon" [size]="20" />
            }
            {{ r.name }}</span
          >
          <span class="value num"
            >{{ format()(r.value) }}
            @if (r.previous !== null) {
              <span class="visually-hidden">, {{ previousName() }}: {{ format()(r.previous) }}</span>
            }
          </span>
          @if (r.note) {
            <span class="note num">{{ r.note }}</span>
          }
          <span class="track" aria-hidden="true">
            <span class="bar" [style.width.%]="r.width" [style.background]="r.color"></span>
            @if (r.mark !== null) {
              <span class="mark" [style.left.%]="r.mark"></span>
            }
          </span>
        </li>
      }
    </ul>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    ul {
      display: flex;
      flex-direction: column;
      gap: 14px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto auto;
      align-items: baseline;
      gap: 4px 12px;
    }
    .name {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .name ui-icon {
      margin-right: 8px;
      color: var(--accent);
      vertical-align: -4px;
    }
    .value {
      font-weight: 500;
      white-space: nowrap;
    }
    .note {
      min-width: 4.5em;
      color: var(--text-2);
      font-size: var(--type-m);
      text-align: right;
      white-space: nowrap;
    }
    .track {
      position: relative;
      grid-column: 1 / -1;
      height: 10px;
      border-radius: var(--round);
      background: var(--sunk);
    }
    .bar {
      position: absolute;
      inset: 0 auto 0 0;
      border-radius: var(--round);
      background: var(--accent);
    }
    .mark {
      position: absolute;
      top: -4px;
      bottom: -4px;
      width: 4px;
      margin-left: -2px;
      border-radius: 2px;
      background: var(--text);
      box-shadow: 0 0 0 2px var(--card);
    }
  `,
})
export class CompareBars {
  readonly label = input.required<string>();
  readonly rows = input.required<CompareRow[]>();
  readonly previousName = input(tr('ui.earlier'));
  readonly format = input<(x: number) => string>((x) => money(x, { digits: 0 }));
  /** End of the scale; give the same one to several lists to compare them by eye. */
  readonly max = input<number | null>(null);

  protected readonly shown = computed(() => {
    const rows = this.rows();
    const max = this.max() ?? Math.max(1, ...rows.flatMap((r) => [r.value, r.previous ?? 0]));
    const at = (x: number) => Math.min(100, (Math.max(0, x) / max) * 100);
    return rows.map((r) => ({ ...r, width: at(r.value), mark: r.previous === null ? null : at(r.previous) }));
  });
}

import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { type Params, RouterLink } from '@angular/router';
import { percent } from '../format';
import { treemap } from './geometry';

export interface MapItem {
  id: number;
  /** Short, inside the tile. */
  label: string;
  /** Whole, for the title and screen readers. */
  name: string;
  /** Size of the tile. */
  value: number;
  /** Colour of the tile: a change as a share, null when it is not known. */
  change: number | null;
  path: string;
}

/** Tiles as large as their value, green for a gain and red for a loss, the stronger the bigger the change. */
@Component({
  selector: 'ui-treemap',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul [attr.aria-label]="label()" [style.height.px]="height()">
      @for (t of tiles(); track t.id) {
        <li
          [style.left.px]="t.x"
          [style.top.px]="t.y"
          [style.width.px]="t.width - 2"
          [style.height.px]="t.height - 2"
        >
          <a
            [routerLink]="t.path"
            [queryParams]="query()"
            [title]="t.title"
            [attr.aria-label]="t.title"
            [class]="t.tone"
            [style.--deep.%]="t.deep"
          >
            @if (t.width > 46 && t.height > 30) {
              <strong [class.big]="t.width > 110 && t.height > 70">{{ t.label }}</strong>
              @if (t.height > 50) {
                <span class="num">{{ t.text }}</span>
              }
            }
          </a>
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
      position: relative;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      position: absolute;
    }
    a {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100%;
      padding: 8px 10px;
      overflow: hidden;
      border-radius: var(--radius-xs);
      background: var(--sunk);
      font-size: var(--type-s);
      line-height: 1.3;
      text-decoration: none;
    }
    a.gain {
      background: color-mix(in srgb, var(--up) var(--deep), var(--ok-soft));
    }
    a.loss {
      background: color-mix(in srgb, var(--err) var(--deep), var(--err-soft));
    }
    a:hover {
      outline: 2px solid var(--text);
      outline-offset: -2px;
    }
    strong {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    strong.big {
      font-size: var(--type-l);
    }
  `,
})
export class Treemap {
  readonly label = input.required<string>();
  readonly items = input.required<MapItem[]>();
  readonly height = input(420);
  readonly query = input<Params>({});
  /** The change that gets the strongest colour. */
  readonly full = input(0.03);
  private readonly width = signal(0);

  protected readonly tiles = computed(() => {
    const items = this.items();
    return treemap(
      items.map((i) => i.value),
      this.width(),
      this.height(),
    ).map((t) => {
      const i = items[t.index]!;
      const text = i.change === null ? '–' : percent(i.change, { sign: true });
      return {
        ...t,
        id: i.id,
        path: i.path,
        label: i.label,
        text,
        title: `${i.label} ${text}, ${i.name}`,
        tone: !i.change ? '' : i.change > 0 ? 'gain' : 'loss',
        // Dark text stays readable up to here.
        deep: Math.min(1, Math.abs(i.change ?? 0) / this.full()) * 38,
      };
    });
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const size = new ResizeObserver(([e]) => this.width.set(Math.floor(e!.contentRect.width)));
      size.observe(host);
      destroy.onDestroy(() => size.disconnect());
    });
  }
}

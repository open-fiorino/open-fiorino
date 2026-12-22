import {
  afterNextRender,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
} from '@angular/core';
import { Icon } from './icon';
import { locale } from '../core/i18n';

type Value = string | number | boolean | null | undefined;
/** Sum of one column, for the row under a table; empty values count as nothing. */
export const sumOf = <T>(rows: readonly T[], value: (row: T) => number | null | undefined) =>
  Math.round(rows.reduce((s, r) => s + (value(r) ?? 0), 0) * 100) / 100;

type Getters<T> = Record<string, (row: T) => Value>;

/** `values.0` of a row; a key without dots is a plain property. */
const read = (row: unknown, path: string) =>
  path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | null)?.[k], row) as Value;

/** Empty values go last whichever way the rest is sorted. */
function compare(a: Value, b: Value, sign: number): number {
  const [noA, noB] = [a, b].map((v) => v === null || v === undefined || v === '');
  if (noA || noB) return Number(noA) - Number(noB);
  if (typeof a === 'string' && typeof b === 'string') return sign * a.localeCompare(b, locale());
  return sign * (Number(a) - Number(b));
}

/**
 * Order of a table, `key` or `-key` for descending, as the list endpoints take it. `rows` sorts what is
 * already here; a list read page by page sends `order()` to the server instead. `kept`: where the order
 * lives when it is not only here, e.g. in the address.
 */
export class Sort {
  private readonly own = signal('');
  readonly order = computed(() => (this.kept ? this.kept.get() : this.own()) || this.start);

  constructor(
    private readonly start = '',
    private readonly kept?: { get: () => string; set: (order: string) => void },
  ) {}

  /** The first click sorts one way, the next one turns it round. */
  pick(key: string, down: boolean) {
    const now = this.order();
    const next = now === key ? `-${key}` : now === `-${key}` ? key : down ? `-${key}` : key;
    if (this.kept) this.kept.set(next);
    else this.own.set(next);
  }

  /** `by`: what to compare when a column shows something else than the property of its name. */
  rows<T>(rows: readonly T[], by: Getters<T> = {}): T[] {
    const order = this.order();
    if (!order) return [...rows];
    const key = order.replace(/^-/, '');
    const value = by[key] ?? ((row: T) => read(row, key));
    const sign = order.startsWith('-') ? -1 : 1;
    return rows
      .map((row) => ({ row, v: value(row) }))
      .sort((a, b) => compare(a.v, b.v, sign))
      .map((x) => x.row);
  }
}

/**
 * Column heading that sorts its table: `<th scope="col" [uiSort]="sort" key="amount">`. Numbers start
 * from the largest (`class="right"`), text from A; `down` starts a date column from the newest.
 */
@Component({
  selector: 'th[uiSort]',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.aria-sort]': 'state()' },
  template: `<button
    type="button"
    class="sort"
    [attr.tabindex]="seen() ? null : -1"
    (click)="uiSort().pick(key(), down() || right())"
  >
    <ng-content /><ui-icon [name]="state() === 'ascending' ? 'up' : 'chevron'" />
  </button>`,
})
export class SortHead {
  readonly uiSort = input.required<Sort>();
  readonly key = input.required<string>();
  readonly down = input(false, { transform: booleanAttribute });
  readonly class = input('');
  /** A phone hides the headings of a short table: screen readers still get them, the Tab key does not. */
  protected readonly seen = signal(true);
  protected readonly right = computed(() => /\bright\b/.test(this.class()));
  protected readonly state = computed(() => {
    const order = this.uiSort().order();
    return order === this.key() ? 'ascending' : order === `-${this.key()}` ? 'descending' : null;
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const head = host.closest('thead');
      if (!head || typeof ResizeObserver === 'undefined') return;
      const size = new ResizeObserver(() => this.seen.set(head.offsetWidth > 1));
      size.observe(head);
      destroy.onDestroy(() => size.disconnect());
    });
  }
}

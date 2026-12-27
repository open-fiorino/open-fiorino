import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { Api, errorText, get } from '../../core/api';
import { Amount, Button, Card, DayPipe, Mark, MoneyPipe, Notice, plural } from '../../ui';
import { lookOf } from './look';
import type { Category, Proposal, Proposals } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

interface Done {
  categoryId: number;
  category: string;
}

const many = (n: number) => plural(n, 'common.transactionCount');

/**
 * Transactions without a category with a proposal from similar ones: take one, take all, or pick another;
 * every choice can be taken back while the panel is open.
 */
@Component({
  selector: 'app-assign-panel',
  imports: [TranslocoPipe, Amount, Button, Card, DayPipe, Mark, MoneyPipe, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown(); as p) {
      <ui-card>
        <div class="row between">
          <div>
            <h2>
              {{
                left()
                  ? ('transactions.withoutCategoryCount' | transloco: { leftLabel: leftLabel() })
                  : ('transactions.allCategorized' | transloco)
              }}
            </h2>
            @if (left()) {
              <p class="meta">
                {{ 'transactions.proposalsLead' | transloco: { amount: (p.amount | money: 'sign') } }}
              </p>
            }
          </div>
          <button
            uiButton="secondary"
            type="button"
            [attr.aria-expanded]="expanded()"
            (click)="expanded.set(!expanded())"
          >
            {{ expanded() ? ('transactions.collapse' | transloco) : ('transactions.assign' | transloco) }}
          </button>
        </div>
        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }
        @if (expanded()) {
          <div class="row">
            @if (bulk(); as b) {
              <span aria-live="polite">{{
                'transactions.assignedCount' | transloco: { length: assigned(b.length) }
              }}</span>
              <button uiButton="link" [small]="true" type="button" (click)="undoAll(b)">
                {{ 'common.undo' | transloco }}
              </button>
            } @else if (acceptable().length) {
              <button uiButton type="button" [small]="true" (click)="acceptAll()">
                {{ 'transactions.acceptAll' | transloco: { length: acceptable().length } }}
              </button>
            }
          </div>
          <ul class="rows">
            @for (t of whole() ? p.items : p.items.slice(0, 5); track t.id) {
              <li>
                <div class="what">
                  <strong>{{ t.counterparty || t.description }}</strong>
                  <span class="meta">{{ t.date | day }} · {{ t.account }}</span>
                </div>
                <ui-amount
                  class="num"
                  [class.up]="t.amount > 0"
                  [class.down]="t.amount < 0"
                  [amount]="t.amount"
                  [currency]="t.currency"
                  [pln]="t.pln"
                />
                <div class="pick">
                  @if (done()[t.id]; as d) {
                    <span class="chosen"
                      ><ui-mark
                        [icon]="look(d.categoryId).icon"
                        [color]="look(d.categoryId).color"
                        [small]="true"
                      />{{ d.category }}</span
                    >
                    <button
                      uiButton="link"
                      [small]="true"
                      type="button"
                      [attr.aria-label]="
                        'transactions.undoCategoryOf'
                          | transloco: { description: t.counterparty || t.description }
                      "
                      (click)="undo(t)"
                    >
                      {{ 'common.undo' | transloco }}
                    </button>
                  } @else {
                    @if (t.categoryId && t.category) {
                      <button
                        uiButton="secondary"
                        [small]="true"
                        type="button"
                        [attr.aria-label]="
                          'transactions.acceptFor'
                            | transloco
                              : { category: t.category, description: t.counterparty || t.description }
                        "
                        (click)="accept(t, t.categoryId, t.category)"
                      >
                        <ui-mark
                          [icon]="look(t.categoryId).icon"
                          [color]="look(t.categoryId).color"
                          [small]="true"
                        />{{ t.category }}
                      </button>
                    }
                    <select
                      [attr.aria-label]="
                        'transactions.pickCategoryFor'
                          | transloco: { description: t.counterparty || t.description }
                      "
                      (change)="pick(t, $event)"
                    >
                      <option value="">
                        {{
                          t.categoryId
                            ? ('transactions.otherCategory' | transloco)
                            : ('transactions.pick' | transloco)
                        }}
                      </option>
                      @for (c of categories(); track c.id) {
                        <option [value]="c.id">{{ c.name }}</option>
                      }
                    </select>
                  }
                </div>
              </li>
            }
          </ul>
          @if (!whole() && p.items.length > 5) {
            <button uiButton="link" class="rest" type="button" (click)="whole.set(true)">
              {{ 'transactions.showMore' | transloco: { count: p.items.length - 5 } }}
            </button>
          } @else if (p.count > p.items.length) {
            <p class="meta">
              {{ 'transactions.shownNewest' | transloco: { length: p.items.length, count: p.count } }}
            </p>
          }
        }
      </ui-card>
    }
  `,
  styles: `
    .rest {
      align-self: flex-start;
    }
    .chosen {
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    h2 {
      font-size: var(--type-l);
    }
    ul {
      display: flex;
      flex-direction: column;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: minmax(0, 3fr) auto minmax(0, 2fr);
      gap: 8px 16px;
      align-items: center;
      padding: 10px 0;
      border-top: 1px solid var(--line);
    }
    .what {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .what span {
      display: block;
    }
    .pick {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      justify-content: flex-end;
      min-width: 0;
    }
    @media (max-width: 760px) {
      li {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .pick {
        grid-column: 1 / -1;
        justify-content: flex-start;
      }
    }
  `,
})
export class AssignPanel {
  private readonly api = inject(Api);
  readonly categories = input<Category[]>([]);
  /** Raised by the page when transactions changed elsewhere. */
  readonly version = input(0);
  readonly changed = output<void>();

  protected readonly proposals = get<Proposals>(() => ({ url: 'bank/transactions/proposals' }));
  protected readonly expanded = signal(true);
  /** A few come first, so the list of transactions below is not far away. */
  protected readonly whole = signal(false);
  protected readonly done = signal<Record<number, Done>>({});
  protected readonly bulk = signal<number[] | null>(null);
  protected readonly error = signal('');
  protected look(categoryId: number) {
    const c = this.categories().find((x) => x.id === categoryId);
    return lookOf(c?.name, c?.look);
  }
  protected readonly assigned = (n: number) => plural(n, 'transactions.transactionCountAccusative');

  protected readonly shown = computed(() => {
    const p = this.proposals.hasValue() ? this.proposals.value() : undefined;
    return p && (p.count || Object.keys(this.done()).length) ? p : null;
  });
  protected readonly left = computed(() => {
    const p = this.shown();
    if (!p) return 0;
    return p.count - p.items.filter((t) => this.done()[t.id]).length;
  });
  protected readonly leftLabel = computed(() => many(this.left()));
  protected readonly acceptable = computed(() =>
    (this.shown()?.items ?? []).filter((t) => t.categoryId && t.category && !this.done()[t.id]),
  );

  constructor() {
    let first = true;
    effect(() => {
      this.version();
      if (first) {
        first = false;
        return;
      }
      untracked(() => {
        this.done.set({});
        this.bulk.set(null);
        this.proposals.reload();
      });
    });
  }

  protected accept(t: Proposal, categoryId: number, category: string) {
    return this.send([{ id: t.id, categoryId }], () => {
      this.done.update((d) => ({ ...d, [t.id]: { categoryId, category } }));
      this.bulk.set(null);
    });
  }

  protected pick(t: Proposal, e: Event) {
    const id = Number((e.target as HTMLSelectElement).value);
    const c = this.categories().find((x) => x.id === id);
    if (c) void this.accept(t, c.id, c.name);
  }

  protected undo(t: Proposal) {
    return this.send([{ id: t.id, categoryId: null }], () => {
      this.done.update((d) => {
        const { [t.id]: _, ...rest } = d;
        return rest;
      });
      this.bulk.set(null);
    });
  }

  protected acceptAll() {
    const items = this.acceptable();
    return this.send(
      items.map((t) => ({ id: t.id, categoryId: t.categoryId! })),
      () => {
        this.done.update((d) => ({
          ...d,
          ...Object.fromEntries(
            items.map((t) => [t.id, { categoryId: t.categoryId!, category: t.category! }]),
          ),
        }));
        this.bulk.set(items.map((t) => t.id));
      },
    );
  }

  protected undoAll(ids: number[]) {
    return this.send(
      ids.map((id) => ({ id, categoryId: null })),
      () => {
        this.done.update((d) =>
          Object.fromEntries(Object.entries(d).filter(([id]) => !ids.includes(Number(id)))),
        );
        this.bulk.set(null);
      },
    );
  }

  private async send(items: { id: number; categoryId: number | null }[], after: () => void) {
    this.error.set('');
    try {
      await this.api.post('bank/transactions/assign', { items });
      after();
      this.changed.emit();
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}

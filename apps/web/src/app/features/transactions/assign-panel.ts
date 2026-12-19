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
import { Amount, Button, Card, DayPipe, MoneyPipe, Notice, plural } from '../../ui';
import type { Category, Proposal, Proposals } from './model';

interface Done {
  categoryId: number;
  category: string;
}

const many = (n: number) => plural(n, 'transakcja', 'transakcje', 'transakcji');

/**
 * Transactions without a category with a proposal from similar ones: take one, take all, or pick another;
 * every choice can be taken back while the panel is open.
 */
@Component({
  selector: 'app-assign-panel',
  imports: [Amount, Button, Card, DayPipe, MoneyPipe, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown(); as p) {
      <ui-card>
        <div class="row between">
          <div>
            <h2>{{ left() ? leftLabel() + ' bez kategorii' : 'Wszystko ma kategorię' }}</h2>
            @if (left()) {
              <p class="meta">
                Razem {{ p.amount | money: 'sign' }}. Propozycje biorą się z podobnych transakcji.
              </p>
            }
          </div>
          <button
            uiButton="secondary"
            type="button"
            [attr.aria-expanded]="expanded()"
            (click)="expanded.set(!expanded())"
          >
            {{ expanded() ? 'Zwiń' : 'Przypisz' }}
          </button>
        </div>
        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }
        @if (expanded()) {
          <div class="row">
            @if (bulk(); as b) {
              <span aria-live="polite">Przypisano {{ assigned(b.length) }}.</span>
              <button uiButton="link" [small]="true" type="button" (click)="undoAll(b)">Cofnij</button>
            } @else if (acceptable().length) {
              <button uiButton type="button" [small]="true" (click)="acceptAll()">
                Przyjmij wszystkie ({{ acceptable().length }})
              </button>
            }
          </div>
          <ul>
            @for (t of p.items; track t.id) {
              <li>
                <div class="what">
                  <strong>{{ t.description || t.counterparty }}</strong>
                  <span class="meta">{{ t.date | day }} · {{ t.account }}</span>
                </div>
                <ui-amount class="num" [amount]="t.amount" [currency]="t.currency" [pln]="t.pln" />
                <div class="pick">
                  @if (done()[t.id]; as d) {
                    <span>{{ d.category }}</span>
                    <button
                      uiButton="link"
                      [small]="true"
                      type="button"
                      [attr.aria-label]="'Cofnij kategorię: ' + (t.description || t.counterparty)"
                      (click)="undo(t)"
                    >
                      Cofnij
                    </button>
                  } @else {
                    @if (t.categoryId && t.category) {
                      <button
                        uiButton="secondary"
                        [small]="true"
                        type="button"
                        [attr.aria-label]="
                          'Przyjmij ' + t.category + ': ' + (t.description || t.counterparty)
                        "
                        (click)="accept(t, t.categoryId, t.category)"
                      >
                        {{ t.category }}
                      </button>
                    }
                    <select
                      class="other"
                      [attr.aria-label]="'Wybierz kategorię: ' + (t.description || t.counterparty)"
                      (change)="pick(t, $event)"
                    >
                      <option value="">{{ t.categoryId ? 'Inna…' : 'Wybierz…' }}</option>
                      @for (c of categories(); track c.id) {
                        <option [value]="c.id">{{ c.name }}</option>
                      }
                    </select>
                  }
                </div>
              </li>
            }
          </ul>
          @if (p.count > p.items.length) {
            <p class="meta">Pokazujemy {{ p.items.length }} najnowszych z {{ p.count }}.</p>
          }
        }
      </ui-card>
    }
  `,
  styles: `
    h2 {
      font-size: 1.125rem;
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
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 22rem);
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
    .other {
      min-height: 36px;
      max-width: 100%;
      padding: 4px 8px;
      border: 1px solid var(--line-strong, var(--line));
      border-radius: 8px;
      background: var(--card);
      color: var(--text);
      font: inherit;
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
  protected readonly done = signal<Record<number, Done>>({});
  protected readonly bulk = signal<number[] | null>(null);
  protected readonly error = signal('');
  protected readonly assigned = (n: number) => plural(n, 'transakcję', 'transakcje', 'transakcji');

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

import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Features } from '../../core/features';
import { Api, get, getPage } from '../../core/api';
import { Auth } from '../../core/auth';
import { attempt, type Note, Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Card,
  Check,
  DayPipe,
  Details,
  Empty,
  Field,
  Form,
  longMonth,
  plain,
  MoneyPipe,
  Notice,
  Pill,
  day,
  UiInput,
} from '../../ui';
import { today } from '../../core/today';
import { type Category, type Personal, type Transaction } from '../transactions/model';
import { debounce } from '../../core/debounce';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

interface Hidden {
  id: number;
  date: string;
  amount: number;
  description: string;
  account: string;
  currency: string;
  until: string | null;
  from: { id: number; name: string }[];
}

interface HideRule {
  on: boolean;
  categoryId: number | null;
  hiddenFrom: number[];
  days: number | null;
}

const REVEAL = [
  { value: '14', label: tr('household.after14Days') },
  { value: '30', label: tr('household.after30Days') },
  { value: '', label: tr('household.untilRevealed') },
];

/** "Ukryte zakupy": what the member hid, what others hid from them this month, and hiding new gifts by itself. */
@Component({
  selector: 'app-hidden-card',
  host: { class: 'stack' },
  imports: [
    TranslocoPipe,
    Actions,
    Button,
    Card,
    Check,
    DayPipe,
    Details,
    Empty,
    Field,
    Form,
    FormsModule,
    MoneyPipe,
    Notice,
    Pill,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'household.hiddenPurchases' | transloco">
      @if (writer()) {
        <ng-container uiCardActions>
          <button
            uiButton="secondary"
            type="button"
            [attr.aria-expanded]="searching()"
            aria-controls="ukryj-zakup"
            (click)="searching.set(!searching())"
          >
            {{ 'household.hidePurchase' | transloco }}
          </button>
        </ng-container>
      }
      <ui-details [label]="'household.howItWorks' | transloco">
        <p>
          {{ 'household.hiddenExplained' | transloco: { myName: myName() } }}
        </p>
      </ui-details>
      @if (message(); as m) {
        <ui-notice [kind]="m.kind">{{ m.text }}</ui-notice>
      }

      @if (searching()) {
        <div
          id="ukryj-zakup"
          class="search"
          role="region"
          [attr.aria-label]="'household.pickPurchase' | transloco"
        >
          <ui-field [label]="'household.findPurchase' | transloco">
            <input
              uiInput
              type="search"
              [placeholder]="'household.searchExample' | transloco"
              [(ngModel)]="text"
            />
          </ui-field>
          @for (c of candidates(); track c.id) {
            <div class="item">
              <span class="what">
                <span class="name">{{ c.description || c.counterparty }}</span>
                <span class="meta">{{ c.date | day }} · {{ c.account }}</span>
              </span>
              <span class="num">{{ c.amount | money: 'sign' : c.currency }}</span>
              <button
                uiButton="secondary"
                [small]="true"
                type="button"
                [attr.aria-label]="
                  'household.hideItem' | transloco: { description: c.description || c.counterparty }
                "
                (click)="hide(c)"
              >
                {{ 'household.hide' | transloco }}
              </button>
            </div>
          } @empty {
            <p class="meta">
              {{
                'household.nothingToHide'
                  | transloco: { more: query() ? ('household.forQuery' | transloco: { query: query() }) : '' }
              }}
            </p>
          }
        </div>
      }

      <h3>{{ 'household.hiddenByYou' | transloco }}</h3>
      @for (h of mine.value() ?? []; track h.id) {
        <div class="item">
          <span class="what">
            <span class="name">{{ h.description }}</span>
            <span class="meta">{{ h.date | day }} · {{ h.account }}</span>
          </span>
          <ui-pill>{{ label(h) }}</ui-pill>
          <span class="num">{{ h.amount | money: 'sign' : h.currency }}</span>
        </div>
        <div class="row">
          <button uiButton="secondary" [small]="true" type="button" (click)="reveal(h)">
            {{ 'household.revealNow' | transloco }}
          </button>
          <button
            uiButton="link"
            [small]="true"
            type="button"
            [attr.aria-expanded]="editing() === h.id"
            (click)="edit(h)"
          >
            {{ 'household.changeDate' | transloco }}
          </button>
        </div>
        @if (editing() === h.id) {
          <form class="date" [uiForm]="dateForm" (submitted)="saveDate(h)">
            <ui-field [label]="'household.revealOn' | transloco" [hint]="'household.revealHint' | transloco">
              <input uiInput type="date" name="until" [min]="tomorrow" [(ngModel)]="until" />
            </ui-field>
            <ui-actions
              ><button uiButton [busy]="dateForm.busy()">
                {{ 'household.saveDate' | transloco }}
              </button></ui-actions
            >
          </form>
        }
      } @empty {
        <ui-empty
          small
          scene="nothingHidden"
          [heading]="'household.nothingHidden' | transloco"
          [text]="writer() ? ('household.nothingHiddenText' | transloco) : ''"
        />
      }

      @if (personal.value(); as p) {
        <h3>{{ 'household.hiddenFromYou' | transloco: { month: month(p.month) } }}</h3>
        @for (x of p.people; track x.userId) {
          <p class="item">
            <span class="what">{{ 'household.personalSpending' | transloco: { name: x.name } }}</span>
            <span class="num">{{ x.amount | money }}</span>
          </p>
        }
      }

      @if (writer() && budgeting() && rule.value()) {
        <h3>{{ 'household.hideNew' | transloco }}</h3>
        @if (ruleSaved(); as m) {
          <ui-notice kind="success">{{ m }}</ui-notice>
        }
        <form [uiForm]="ruleForm" (submitted)="saveRule()">
          <ui-check [label]="'household.hideNewCategory' | transloco" [(checked)]="on" />
          <fieldset class="rule" [disabled]="!on()">
            <ui-field [label]="'common.category' | transloco">
              <select uiInput name="categoryId" [(ngModel)]="categoryId">
                @for (c of categories.value() ?? []; track c.id) {
                  <option [ngValue]="c.id">{{ c.name }}</option>
                }
              </select>
            </ui-field>
            <fieldset class="who">
              <legend>{{ 'household.fromWhom' | transloco }}</legend>
              @for (x of personal.value()?.people ?? []; track x.userId) {
                <ui-check
                  [label]="x.name"
                  [checked]="from().includes(x.userId)"
                  (checkedChange)="pick(x.userId, $event)"
                />
              }
            </fieldset>
            <ui-field [label]="'household.reveal' | transloco">
              <select uiInput name="days" [(ngModel)]="days">
                @for (r of reveals; track r.value) {
                  <option [value]="r.value">{{ r.label }}</option>
                }
              </select>
            </ui-field>
          </fieldset>
          <ui-actions
            ><button uiButton="secondary" [busy]="ruleForm.busy()">
              {{ 'common.save' | transloco }}
            </button></ui-actions
          >
        </form>
      }
    </ui-card>
  `,
  styles: `
    h3 {
      margin: 16px 0 4px;
      font-size: var(--type-base);
    }
    .item {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 0;
      padding-block: 8px;
    }
    .what {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .name {
      font-weight: 500;
      overflow-wrap: anywhere;
    }
    .num {
      white-space: nowrap;
      font-weight: 500;
    }
    .row {
      display: flex;
      gap: 8px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--line);
    }
    .search {
      display: grid;
      gap: 4px;
      margin-block: 8px 16px;
    }
    .date {
      margin-block: 8px;
    }
    .rule,
    .who {
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
      display: grid;
      gap: 8px;
    }
    .who legend {
      padding: 0;
      font-weight: 500;
    }
    @media (max-width: 480px) {
      .item {
        flex-wrap: wrap;
      }
    }
  `,
})
export class HiddenCard {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  protected readonly writer = this.auth.canImport;
  /** Hiding by a category needs categories, which show only with a budget. */
  protected readonly budgeting = inject(Features).budgeting;
  protected readonly myName = computed(() => this.auth.user()?.name ?? '');
  protected readonly month = longMonth;
  protected readonly reveals = REVEAL;
  protected readonly tomorrow = today(1);
  protected readonly message = signal<Note | null>(null);

  protected readonly mine = get<Hidden[]>(() => ({ url: 'bank/hidden' }));
  protected readonly personal = get<Personal>(() => ({
    url: 'bank/personal',
    query: { month: today().slice(0, 7) },
  }));
  protected readonly rule = get<HideRule>(() => (this.writer() ? { url: 'bank/hide-rule' } : undefined));
  protected readonly categories = get<Category[]>(() =>
    this.writer() ? { url: 'bank/categories' } : undefined,
  );

  protected readonly searching = signal(false);
  protected readonly text = signal('');
  protected readonly query = signal('');
  private readonly found = getPage<Transaction>(() =>
    this.searching()
      ? { url: 'bank/transactions', query: { q: this.query(), kind: 'expense', pageSize: 8 } }
      : undefined,
  );
  protected readonly candidates = computed(() =>
    (this.found.hasValue() ? this.found.value().items : []).filter((t) => t.canHide && !t.privacy),
  );

  protected readonly editing = signal<number | null>(null);
  protected readonly until = signal('');
  protected readonly dateForm = new Submit();

  protected readonly ruleForm = new Submit();
  protected readonly ruleSaved = signal('');
  protected readonly on = linkedSignal(() => this.rule.value()?.on ?? false);
  /** Presents until the person picks another one, as they are what is hidden most. */
  protected readonly categoryId = linkedSignal(() => {
    const all = this.categories.value() ?? [];
    const presents = plain(tr('household.presents'));
    return (
      this.rule.value()?.categoryId ??
      (all.find((c) => plain(c.name).startsWith(presents)) ?? all[0])?.id ??
      null
    );
  });
  protected readonly days = linkedSignal(() => {
    const r = this.rule.value();
    return r?.on ? String(r.days ?? '') : '14';
  });
  protected readonly from = linkedSignal(() => {
    const r = this.rule.value();
    return r?.on ? r.hiddenFrom : (this.personal.value()?.people.map((p) => p.userId) ?? []);
  });

  constructor() {
    debounce(this.text, this.query);
  }

  protected label(h: Hidden): string {
    const names = h.from.map((f) => f.name).join(', ');
    return tr('household.hiddenFrom', {
      names,
      word: h.until
        ? tr('household.untilDate', { until: day(h.until) })
        : tr('household.untilRevealedInline'),
    });
  }

  protected async hide(t: Transaction) {
    const others = this.personal.value()?.people.map((p) => p.userId) ?? [];
    await this.act(
      () => this.api.put(`bank/transactions/${t.id}/privacy`, { hiddenFrom: others, until: null }),
      tr('household.hiddenDone', { description: t.description || t.counterparty }),
    );
    this.searching.set(false);
    this.text.set('');
  }

  protected async reveal(h: Hidden) {
    await this.act(
      () => this.api.put(`bank/transactions/${h.id}/privacy`, { hiddenFrom: [], until: null }),
      tr('household.revealedDone', { description: h.description }),
    );
  }

  protected edit(h: Hidden) {
    this.dateForm.reset();
    this.until.set(h.until ?? '');
    this.editing.set(this.editing() === h.id ? null : h.id);
  }

  protected async saveDate(h: Hidden) {
    const ok = await this.dateForm.run(() =>
      this.api.put(`bank/transactions/${h.id}/privacy`, {
        hiddenFrom: h.from.map((f) => f.id),
        until: this.until() || null,
      }),
    );
    if (!ok) return;
    this.editing.set(null);
    this.message.set({ kind: 'success', text: tr('household.dateSaved') });
    this.mine.reload();
  }

  protected pick(id: number, on: boolean) {
    this.from.update((ids) => (on ? [...ids, id] : ids.filter((x) => x !== id)));
  }

  protected async saveRule() {
    this.ruleSaved.set('');
    const ok = await this.ruleForm.run(() =>
      this.api.put('bank/hide-rule', {
        on: this.on(),
        categoryId: this.categoryId(),
        hiddenFrom: this.from(),
        days: this.days() ? Number(this.days()) : null,
      }),
    );
    if (!ok) return;
    this.ruleSaved.set(this.on() ? tr('household.autoHideSaved') : tr('household.autoHideOff'));
    this.rule.reload();
  }

  private async act(work: () => Promise<unknown>, done: string) {
    await attempt(this.message, work, done);
    this.mine.reload();
    this.found.reload();
  }
}

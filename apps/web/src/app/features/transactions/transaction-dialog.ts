import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Auth } from '../../core/auth';
import { Features } from '../../core/features';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Check,
  DayPipe,
  Details,
  Dialog,
  Field,
  Form,
  Icon,
  Mark,
  money,
  MoneyPipe,
  Notice,
  plural,
  UiInput,
  UiNumber,
  Facts,
} from '../../ui';
import { today } from '../../core/today';
import { TxInstallment } from '../loans/tx-installment';
import type { BankAccount, Category, Personal, Transaction } from './model';
import { destinationText } from './destination';
import { lookOf, tone } from './look';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

interface Part {
  categoryId: number | null;
  amount: number | null;
}

const ORIGINS = {
  user: 'transactions.byHand',
  rule: 'transactions.byRule',
  learned: 'transactions.byHabit',
  company: 'transactions.byCompany',
  bank: 'transactions.byBank',
} as const;
const cents = (x: number | null) => Math.round((x ?? 0) * 100);
const whereOf = (t: Transaction, budgeting = true) =>
  t.transfer ? `a:${t.transferAccountId ?? 'out'}` : t.categoryId && budgeting ? `c:${t.categoryId}` : '';

/**
 * Everything about one transaction in a side panel (a sheet from the bottom on phones): category or a split
 * into parts, a rule for similar ones, the own-transfer mark, note, tags and a possible duplicate.
 */
@Component({
  selector: 'app-transaction-dialog',
  imports: [
    TranslocoPipe,
    Facts,
    Actions,
    Button,
    Check,
    DayPipe,
    Details,
    Dialog,
    Field,
    Form,
    FormsModule,
    Icon,
    Mark,
    MoneyPipe,
    Notice,
    TxInstallment,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'transactions.transaction' | transloco" [side]="true" [(open)]="open">
      @if (tx(); as t) {
        <form [uiForm]="form" (submitted)="save(t)">
          <div class="head">
            <div>
              <strong>{{ t.counterparty || t.description }}</strong>
              <span class="meta">{{ t.date | day }} · {{ t.account }}</span>
            </div>
            <strong class="num nowrap" [class.up]="toneOf(t) === 'up'" [class.down]="toneOf(t) === 'down'">{{
              t.amount | money: 'sign' : t.currency
            }}</strong>
          </div>

          @if (t.duplicate; as d) {
            <ui-notice kind="warning">
              <p>
                {{
                  'transactions.possibleDuplicate'
                    | transloco
                      : {
                          word: d.file
                            ? ('transactions.inStatement' | transloco: { file: d.file })
                            : ('transactions.typedByHand' | transloco),
                          description: d.description,
                        }
                }}
              </p>
              @if (canChange()) {
                <div class="row">
                  <button uiButton="secondary" [small]="true" type="button" (click)="remove(t, true)">
                    {{ 'transactions.removeDuplicate' | transloco }}
                  </button>
                  <button uiButton="link" [small]="true" type="button" (click)="separate(t)">
                    {{ 'transactions.separateTransaction' | transloco }}
                  </button>
                </div>
              }
            </ui-notice>
          }

          @if (!canChange()) {
            <dl uiFacts>
              @if (budgeting()) {
                <dt>{{ 'transactions.categoryOrAccount' | transloco }}</dt>
                <dd>
                  @for (s of t.splits; track $index) {
                    <span class="part-text"
                      >{{ s.category }}:
                      {{ (s.amount < 0 ? -s.amount : s.amount) | money: '' : t.currency }}</span
                    >
                  } @empty {
                    {{ destination(t) }}
                    @if (!t.transfer && origin(); as text) {
                      <span class="sub">{{ text }}</span>
                    }
                  }
                </dd>
              } @else if (t.transfer) {
                <dt>{{ 'transactions.transferBetween' | transloco }}</dt>
                <dd>{{ destination(t) }}</dd>
              }
              @if (t.note) {
                <dt>{{ 'transactions.note' | transloco }}</dt>
                <dd>{{ t.note }}</dd>
              }
              @if (t.tags.length) {
                <dt>{{ 'transactions.tags' | transloco }}</dt>
                <dd>{{ t.tags.join(', ') }}</dd>
              }
            </dl>
          } @else if (parts(); as ps) {
            <fieldset class="split">
              <legend>{{ 'transactions.splitCategories' | transloco }}</legend>
              @for (p of ps; track $index; let i = $index) {
                <div class="part">
                  <ui-field [label]="'transactions.partCategory' | transloco: { number: i + 1 }">
                    <select
                      uiInput
                      required
                      [name]="'part-category-' + i"
                      [ngModel]="p.categoryId"
                      (ngModelChange)="setPart(i, { categoryId: $event })"
                    >
                      <option [ngValue]="null" disabled>{{ 'transactions.pickOne' | transloco }}</option>
                      @for (c of categories(); track c.id) {
                        <option [ngValue]="c.id">{{ c.name }}</option>
                      }
                    </select>
                  </ui-field>
                  <ui-field
                    [label]="'transactions.partAmount' | transloco: { number: i + 1 }"
                    [suffix]="unit(t)"
                  >
                    <input
                      uiInput
                      uiNumber
                      inputmode="decimal"
                      min="0.01"
                      step="0.01"
                      required
                      [name]="'part-amount-' + i"
                      [ngModel]="p.amount"
                      (ngModelChange)="setPart(i, { amount: $event })"
                    />
                  </ui-field>
                  @if (ps.length > 2) {
                    <button
                      uiButton="icon"
                      type="button"
                      [attr.aria-label]="'transactions.removePart' | transloco: { number: i + 1 }"
                      (click)="dropPart(i)"
                    >
                      <ui-icon name="close" />
                    </button>
                  }
                </div>
              }
              <p class="rest" [class.done]="rest() === 0" aria-live="polite">{{ restText(t) }}</p>
              <div class="row">
                <button uiButton="secondary" [small]="true" type="button" (click)="addPart()">
                  <ui-icon name="plus" />{{ 'transactions.addPart' | transloco }}
                </button>
                <button uiButton="link" [small]="true" type="button" (click)="unsplit()">
                  {{ 'transactions.undoSplit' | transloco }}
                </button>
              </div>
            </fieldset>
          } @else if (!budgeting()) {
            <ui-field
              [label]="'transactions.transferBetween' | transloco"
              [hint]="account() === undefined ? '' : ('transactions.transferHint' | transloco)"
            >
              <select uiInput name="transfer" [(ngModel)]="where">
                <option value="">{{ 'transactions.notTransfer' | transloco }}</option>
                <optgroup [label]="'transactions.myAccounts' | transloco">
                  @for (a of otherAccounts(); track a.id) {
                    <option [value]="'a:' + a.id">{{ a.name }}</option>
                  }
                  <option value="a:out">{{ 'transactions.outsideAccountOption' | transloco }}</option>
                </optgroup>
              </select>
            </ui-field>
          } @else {
            <div class="category">
              @if (account() === undefined) {
                <ui-mark [icon]="look().icon" [color]="look().color" />
              } @else {
                <ui-mark icon="swap" />
              }
              <ui-field
                [label]="
                  (t.amount < 0 ? 'transactions.categoryOrTarget' : 'transactions.categoryOrSource')
                    | transloco
                "
                [hint]="hint(t)"
              >
                <select uiInput name="categoryId" [(ngModel)]="where">
                  <option value="">{{ 'transactions.withoutCategory' | transloco }}</option>
                  <optgroup [label]="'transactions.categories' | transloco">
                    @for (c of categories(); track c.id) {
                      <option [value]="'c:' + c.id">{{ c.name }}</option>
                    }
                  </optgroup>
                  <optgroup [label]="'transactions.myAccounts' | transloco">
                    @for (a of otherAccounts(); track a.id) {
                      <option [value]="'a:' + a.id">{{ a.name }}</option>
                    }
                    <option value="a:out">{{ 'transactions.outsideAccountOption' | transloco }}</option>
                  </optgroup>
                </select>
              </ui-field>
              @if (account() === undefined) {
                <button uiButton="secondary" type="button" (click)="split(t)">
                  {{ 'transactions.split' | transloco }}
                </button>
              }
            </div>
            @if (account() === undefined) {
              <ui-check
                [label]="'transactions.alwaysSo' | transloco"
                [hint]="'transactions.alwaysSoHint' | transloco"
                [(checked)]="always"
              />
              @if (always()) {
                <ui-field [label]="'transactions.pattern' | transloco">
                  <input uiInput name="rule" required [(ngModel)]="rule" />
                </ui-field>
              }
            }
          }
          @if (canChange()) {
            <ui-field [label]="'transactions.note' | transloco">
              <textarea uiInput name="note" rows="2" maxlength="500" [(ngModel)]="note"></textarea>
            </ui-field>
            <ui-field
              [label]="'transactions.tags' | transloco"
              [example]="'transactions.tagsHint' | transloco"
            >
              <input uiInput name="tags" [(ngModel)]="tags" autocomplete="off" />
            </ui-field>
          }
          <ui-details [label]="'transactions.bankData' | transloco">
            <dl uiFacts>
              @if (t.currency !== 'PLN' && t.pln !== null) {
                <dt>{{ 'transactions.inZloty' | transloco }}</dt>
                <dd>{{ t.pln | money: 'sign' }}</dd>
              }
              <dt>{{ 'transactions.bankDescription' | transloco }}</dt>
              <dd>{{ t.description || '—' }}</dd>
              @if (t.counterparty) {
                <dt>{{ 'transactions.counterparty' | transloco }}</dt>
                <dd>{{ t.counterparty }}</dd>
              }
              <dt>{{ 'transactions.source' | transloco }}</dt>
              <dd>
                {{
                  t.source === 'file'
                    ? ('transactions.bankStatement' | transloco)
                    : ('transactions.manualEntry' | transloco)
                }}
              </dd>
            </dl>
          </ui-details>
          @if (!canHide()) {
            @if (t.privacy) {
              <p class="meta">{{ 'transactions.hiddenFromNames' | transloco: { names: names(t) } }}</p>
            }
          } @else if (people().length) {
            <fieldset class="who">
              <legend>{{ 'transactions.whoSees' | transloco }}</legend>
              @if (t.privacy && t.privacy.byId !== me()) {
                <p class="meta">
                  {{ 'transactions.hiddenByOther' | transloco: { names: names(t), by: t.privacy.by } }}
                </p>
              } @else {
                @for (p of people(); track p.userId) {
                  <ui-check
                    [label]="p.name"
                    [checked]="!hiddenFrom().includes(p.userId)"
                    (checkedChange)="see(p.userId, $event)"
                  />
                }
                @if (hiddenFrom().length) {
                  <ui-field
                    [label]="'transactions.revealOn' | transloco"
                    [hint]="'transactions.revealHint' | transloco"
                  >
                    <input uiInput type="date" name="until" [min]="tomorrow" [(ngModel)]="until" />
                  </ui-field>
                  <p class="meta">
                    {{
                      (budgeting() ? 'transactions.hideExplained' : 'transactions.hideExplainedPlain')
                        | transloco: { myName: myName() }
                    }}
                  </p>
                }
              }
            </fieldset>
          }
          @if (canChange() || (canHide() && people().length)) {
            <ui-actions>
              <button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button>
              @if (!canChange()) {
                <!-- An importer decides only who sees it. -->
              } @else if (confirming()) {
                <button uiButton="danger" type="button" (click)="remove(t)">
                  {{ 'common.confirmRemove' | transloco }}
                </button>
              } @else {
                <button uiButton="link" type="button" (click)="confirming.set(true)">
                  {{ 'transactions.remove' | transloco }}
                </button>
              }
            </ui-actions>
          }
          @if (confirming() && t.source === 'file') {
            <p class="meta">{{ 'transactions.removeHint' | transloco }}</p>
          }
        </form>
        @if (!t.personal) {
          <app-tx-installment [txId]="t.id" (changed)="saved.emit($event)" />
        }
      }
    </ui-dialog>
  `,
  styles: `
    .head {
      display: flex;
      justify-content: space-between;
      gap: 16px;
    }
    .head > div {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .head span {
      display: block;
    }
    .category {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .category ui-field {
      flex: 1;
      min-width: 0;
    }
    .category ui-mark {
      margin-top: 10px;
    }
    .split {
      display: flex;
      flex-direction: column;
      gap: 12px;
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    .who {
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    legend {
      margin-bottom: 4px;
      padding: 0;
      font-weight: 500;
    }
    .part {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 9rem 44px;
      gap: 10px;
      align-items: start;
    }
    .rest {
      margin: 0;
      color: var(--err);
      font-weight: 500;
    }
    .rest.done {
      color: var(--ok);
    }
    .part-text {
      display: block;
    }
    @media (max-width: 480px) {
      .part {
        grid-template-columns: minmax(0, 1fr) 44px;
      }
      .part ui-field:first-child {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class TransactionDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly tx = input<Transaction | null>(null);
  readonly categories = input<Category[]>([]);
  /** Own accounts the person sees, to pick the other side of a transfer. */
  readonly accounts = input<BankAccount[]>([]);
  /** The other people of the household, from "Wydatki osobiste". */
  readonly people = input<Personal['people']>([]);
  readonly saved = output<string>();

  /** `c:<id>` a category, `a:<id>` an own account, `a:out` an account outside the app, empty for nothing. */
  protected readonly where = signal('');
  protected readonly always = signal(false);
  protected readonly rule = signal('');
  protected readonly note = signal('');
  protected readonly tags = signal('');
  protected readonly parts = signal<Part[] | null>(null);
  protected readonly confirming = signal(false);
  protected readonly hiddenFrom = signal<number[]>([]);
  protected readonly until = signal('');
  private readonly auth = inject(Auth);
  /** Without a budget only an own transfer can be chosen; the category stays as the rules set it. */
  protected readonly budgeting = inject(Features).budgeting;
  protected readonly canChange = computed(() => !!this.tx()?.canChange);
  /** Who chose the category, so a person knows what to change when it is wrong. */
  protected readonly origin = computed(() => {
    const by = this.tx()?.category && this.tx()?.categoryBy;
    return by ? tr(ORIGINS[by]) : '';
  });
  protected readonly canHide = computed(() => !!this.tx()?.canHide);
  protected readonly categoryId = computed(() =>
    this.where().startsWith('c:') ? Number(this.where().slice(2)) : null,
  );
  /** The account chosen for a transfer, null outside the app; undefined when it is no transfer. */
  protected readonly account = computed(() => {
    const w = this.where();
    if (!w.startsWith('a:')) return undefined;
    return w === 'a:out' ? null : Number(w.slice(2));
  });
  protected readonly otherAccounts = computed(() =>
    this.accounts().filter((a) => a.id !== this.tx()?.accountId),
  );
  protected readonly look = computed(() => {
    const c = this.categories().find((x) => x.id === this.categoryId());
    return lookOf(c?.name, c?.look);
  });
  protected readonly destination = destinationText;
  protected toneOf = (t: Transaction) => tone(t.amount, t.transfer);
  protected readonly me = computed(() => this.auth.user()?.id);
  protected readonly myName = computed(() => this.auth.user()?.name ?? '');
  protected readonly tomorrow = today(1);

  /** What is left to split, in grosz of the account currency; negative when the parts are too big. */
  protected readonly rest = computed(() => {
    const t = this.tx();
    const ps = this.parts();
    if (!t || !ps) return 0;
    return Math.abs(cents(t.amount)) - ps.reduce((s, p) => s + cents(p.amount), 0);
  });

  constructor() {
    effect(() => {
      const t = this.tx();
      if (!this.open() || !t) return;
      const budgeting = untracked(this.budgeting);
      this.where.set(whereOf(t, budgeting));
      this.always.set(false);
      this.rule.set(t.pattern);
      this.note.set(t.note);
      this.tags.set(t.tags.join(', '));
      this.parts.set(
        t.splits.length && budgeting
          ? t.splits.map((s) => ({ categoryId: s.categoryId, amount: Math.abs(s.amount) }))
          : null,
      );
      this.form.reset();
      this.confirming.set(false);
      this.hiddenFrom.set(t.privacy?.from.map((f) => f.id) ?? []);
      this.until.set(t.privacy?.until ?? '');
    });
  }

  protected hint(t: Transaction): string {
    if (this.account() !== undefined) return tr('transactions.transferHint');
    return this.where() === whereOf(t) && !t.transfer ? this.origin() : '';
  }

  protected unit = (t: Transaction) => (t.currency === 'PLN' ? tr('common.currency') : t.currency);

  protected restText(t: Transaction) {
    const r = this.rest();
    const amount = (grosz: number) => money(Math.abs(grosz) / 100, { currency: t.currency });
    if (r === 0) return tr('transactions.splitDone', { amount: amount(cents(t.amount)) });
    return r > 0
      ? tr('transactions.leftToSplit', { amount: amount(r) })
      : tr('transactions.splitTooMuch', { amount: amount(r) });
  }

  protected split(t: Transaction) {
    this.always.set(false);
    this.parts.set([
      { categoryId: this.categoryId(), amount: Math.abs(t.amount) },
      { categoryId: null, amount: null },
    ]);
  }

  protected unsplit() {
    this.parts.set(null);
  }

  protected addPart() {
    this.parts.update((ps) => [
      ...(ps ?? []),
      { categoryId: null, amount: this.rest() > 0 ? this.rest() / 100 : null },
    ]);
  }

  protected dropPart(i: number) {
    this.parts.update((ps) => (ps ?? []).filter((_, n) => n !== i));
  }

  protected setPart(i: number, change: Partial<Part>) {
    this.parts.update((ps) => (ps ?? []).map((p, n) => (n === i ? { ...p, ...change } : p)));
  }

  protected names(t: Transaction) {
    return t.privacy?.from.map((f) => f.name).join(', ') ?? '';
  }

  protected see(id: number, sees: boolean) {
    this.hiddenFrom.update((ids) => (sees ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  private privacyChanged(t: Transaction): boolean {
    if (t.privacy && t.privacy.byId !== this.me()) return false;
    const before = t.privacy?.from.map((f) => f.id) ?? [];
    const now = this.hiddenFrom();
    const until = now.length ? this.until() : '';
    return (
      before.length !== now.length ||
      now.some((id) => !before.includes(id)) ||
      (now.length > 0 && until !== (t.privacy?.until ?? ''))
    );
  }

  protected async save(t: Transaction) {
    const body: Record<string, unknown> = {};
    const parts = this.parts();
    const sign = Math.sign(t.amount);
    if (!this.budgeting()) {
      if (this.where() !== whereOf(t, false)) {
        if (this.account() !== undefined) body['transfer'] = { accountId: this.account() };
        // Ends the transfer and lets the rules choose the category again.
        else body['split'] = null;
      }
    } else if (parts) {
      if (this.rest() !== 0) {
        this.form.fail(
          tr('transactions.partsMustSum', {
            amount: money(Math.abs(t.amount), { currency: t.currency }),
            left: this.restText(t),
          }),
        );
        return;
      }
      body['split'] = parts.map((p) => ({ categoryId: p.categoryId, amount: sign * (p.amount ?? 0) }));
    } else if (t.splits.length && this.categoryId() === null) {
      body['split'] = null;
    } else if (this.account() !== undefined) {
      if (this.where() !== whereOf(t)) body['transfer'] = { accountId: this.account() };
    } else {
      if (this.categoryId() !== t.categoryId || this.always() || t.splits.length || t.transfer)
        body['categoryId'] = this.categoryId();
      if (this.always()) body['rule'] = this.rule();
    }
    if (this.note().trim() !== t.note) body['note'] = this.note();
    const tags = this.tags()
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    if (tags.join(',') !== t.tags.join(',')) body['tags'] = tags;
    let changed = 0;
    const privacy = this.privacyChanged(t);
    const ok = await this.form.run(async () => {
      if (privacy) {
        const hiddenFrom = this.hiddenFrom();
        await this.api.put(`bank/transactions/${t.id}/privacy`, {
          hiddenFrom,
          until: hiddenFrom.length && this.until() ? this.until() : null,
        });
      }
      if (this.canChange() && (Object.keys(body).length || !privacy))
        changed = (await this.api.patch<{ changed: number }>(`bank/transactions/${t.id}`, body)).changed;
    });
    if (!ok) return;
    this.open.set(false);
    this.saved.emit(
      changed
        ? tr('transactions.savedWithRule', {
            count: plural(changed, 'transactions.transactionCountAccusative'),
          })
        : tr('common.changesSaved'),
    );
  }

  protected async separate(t: Transaction) {
    if (!(await this.form.run(() => this.api.patch(`bank/transactions/${t.id}`, { notDuplicate: true }))))
      return;
    this.open.set(false);
    this.saved.emit(tr('transactions.savedSeparate'));
  }

  protected async remove(t: Transaction, duplicate = false) {
    if (!(await this.form.run(() => this.api.delete(`bank/transactions/${t.id}`)))) return;
    this.open.set(false);
    this.saved.emit(duplicate ? tr('transactions.duplicateRemoved') : tr('transactions.removed'));
  }
}

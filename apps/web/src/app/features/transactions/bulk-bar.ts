import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Features } from '../../core/features';
import { Submit } from '../../core/submit';
import { Button, Field, Form, Icon, plural, UiInput } from '../../ui';
import type { BankAccount, Category } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const many = (n: number) => plural(n, 'transactions.transactionCountAccusative');

/** One change for every selected transaction: category or the account on the other side, tag, or removal. */
@Component({
  selector: 'app-bulk-bar',
  imports: [TranslocoPipe, Button, Field, Form, FormsModule, Icon, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section [attr.aria-label]="'transactions.selected' | transloco">
      <div class="row between">
        <strong aria-live="polite">{{
          'transactions.selectedCount' | transloco: { length: ids().length }
        }}</strong>
        <button uiButton="link" [small]="true" type="button" (click)="cleared.emit()">
          {{ 'transactions.clearSelection' | transloco }}
        </button>
      </div>
      <form class="inline" [uiForm]="form" (submitted)="send(destination())">
        @if (budgeting()) {
          <ui-field [label]="'transactions.categoryOrAccount' | transloco">
            <select uiInput name="categoryId" [(ngModel)]="where">
              <option value="">{{ 'transactions.withoutCategory' | transloco }}</option>
              <optgroup [label]="'transactions.categories' | transloco">
                @for (c of categories(); track c.id) {
                  <option [value]="'c:' + c.id">{{ c.name }}</option>
                }
              </optgroup>
              <optgroup [label]="'transactions.myAccounts' | transloco">
                @for (a of accounts(); track a.id) {
                  <option [value]="'a:' + a.id">{{ a.name }}</option>
                }
                <option value="a:out">{{ 'transactions.outsideAccountOption' | transloco }}</option>
              </optgroup>
            </select>
          </ui-field>
          <button uiButton="secondary" [busy]="form.busy()">
            {{ 'transactions.assignCategory' | transloco }}
          </button>
        } @else {
          <ui-field [label]="'transactions.transferBetween' | transloco">
            <select uiInput name="transfer" required [(ngModel)]="where">
              <option value="" disabled>{{ 'transactions.pickOne' | transloco }}</option>
              <optgroup [label]="'transactions.myAccounts' | transloco">
                @for (a of accounts(); track a.id) {
                  <option [value]="'a:' + a.id">{{ a.name }}</option>
                }
                <option value="a:out">{{ 'transactions.outsideAccountOption' | transloco }}</option>
              </optgroup>
            </select>
          </ui-field>
          <button uiButton="secondary" [busy]="form.busy()">
            {{ 'transactions.markTransfer' | transloco }}
          </button>
        }
      </form>
      <form class="inline" [uiForm]="tagForm" (submitted)="addTag()">
        <ui-field [label]="'transactions.tag' | transloco">
          <input
            uiInput
            name="tag"
            required
            maxlength="30"
            autocomplete="off"
            [attr.list]="'bulk-tags'"
            [(ngModel)]="tag"
          />
          <datalist id="bulk-tags">
            @for (t of tags(); track t) {
              <option [value]="t"></option>
            }
          </datalist>
        </ui-field>
        <button uiButton="secondary" [busy]="tagForm.busy()">{{ 'transactions.addTag' | transloco }}</button>
      </form>
      <div class="row">
        @if (confirming()) {
          <button uiButton="danger" type="button" (click)="send({ remove: true })">
            <ui-icon name="trash" />{{ 'transactions.confirmRemoveCount' | transloco: { count: count() } }}
          </button>
          <button uiButton="link" type="button" (click)="confirming.set(false)">
            {{ 'transactions.doNotRemove' | transloco }}
          </button>
        } @else {
          <button uiButton="link" type="button" (click)="confirming.set(true)">
            {{ 'transactions.removeSelected' | transloco }}
          </button>
        }
      </div>
    </section>
  `,
  styles: `
    section {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 16px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--sunk);
    }
  `,
})
export class BulkBar {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  protected readonly tagForm = new Submit();
  readonly ids = input.required<number[]>();
  readonly categories = input<Category[]>([]);
  readonly accounts = input<BankAccount[]>([]);
  readonly tags = input<string[]>([]);
  readonly done = output<string>();
  readonly cleared = output<void>();
  /** Without a budget only an own transfer can be marked: no category is chosen or taken away. */
  protected readonly budgeting = inject(Features).budgeting;
  /** `c:<id>` a category, `a:<id>` an own account, `a:out` one outside the app, empty for no category. */
  protected readonly where = signal('');
  protected readonly tag = signal('');
  protected readonly confirming = signal(false);

  protected count = () => many(this.ids().length);

  protected destination(): Record<string, unknown> {
    const w = this.where();
    if (w.startsWith('a:')) return { transfer: { accountId: w === 'a:out' ? null : Number(w.slice(2)) } };
    return { categoryId: w ? Number(w.slice(2)) : null };
  }

  protected async addTag() {
    if (await this.send({ tag: this.tag() }, this.tagForm)) this.tag.set('');
  }

  protected async send(action: Record<string, unknown>, form = this.form): Promise<boolean> {
    let changed = 0;
    const ok = await form.run(async () => {
      changed = (
        await this.api.post<{ changed: number }>('bank/transactions/bulk', { ids: this.ids(), ...action })
      ).changed;
    });
    if (!ok) return false;
    this.confirming.set(false);
    const what =
      'remove' in action
        ? tr('transactions.removedCount', { changed: many(changed) })
        : 'tag' in action
          ? tr('transactions.tagAdded', { trim: String(action['tag']).trim(), changed: many(changed) })
          : 'transfer' in action
            ? tr('transactions.markedTransfer', { changed: many(changed) })
            : tr('transactions.categoryChanged', { changed: many(changed) });
    this.done.emit(what);
    return true;
  }
}

import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Sort,
  Actions,
  Button,
  Card,
  Dialog,
  Field,
  Form,
  Icon,
  MoneyPipe,
  Pill,
  shortDay,
  SortHead,
  Table,
  UiInput,
} from '../../ui';
import { today } from '../../core/today';
import { type BankAccount } from './model';
import { RemoveDialog, type Thing } from '../removal/removal';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Bank accounts with their balance today; a balance can be typed in for a given day. */
@Component({
  selector: 'app-bank-accounts',
  imports: [
    SortHead,
    TranslocoPipe,
    Actions,
    Button,
    Card,
    Dialog,
    Field,
    Form,
    FormsModule,
    MoneyPipe,
    Icon,
    Pill,
    RemoveDialog,
    Table,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'common.accounts' | transloco">
      <ui-table>
        <table>
          <thead>
            <tr>
              <th scope="col" [uiSort]="sort" key="name">{{ 'common.account' | transloco }}</th>
              <th scope="col" class="right" [uiSort]="sort" key="balance">
                {{ 'transactions.balance' | transloco }}
              </th>
              <th scope="col">{{ 'transactions.balanceSource' | transloco }}</th>
              @if (anyChange()) {
                <th scope="col">
                  <span class="visually-hidden">{{ 'common.actions' | transloco }}</span>
                </th>
              }
            </tr>
          </thead>
          <tbody>
            @for (a of sort.rows(accounts()); track a.id) {
              <tr>
                <th scope="row" class="lead">
                  {{ a.name }}
                  @if (a.business) {
                    <ui-pill>{{ 'transactions.businessInline' | transloco }}</ui-pill>
                  }
                  <span class="sub">{{ detail(a) }}</span>
                </th>
                <td class="right" [attr.data-label]="'transactions.balance' | transloco">
                  <strong>{{ a.balance | money: '' : a.currency }}</strong>
                </td>
                <td [attr.data-label]="'transactions.balanceSource' | transloco">{{ source(a) }}</td>
                @if (anyChange()) {
                  <td class="right">
                    @if (a.canChange) {
                      <span class="acts">
                        <button
                          uiButton="link"
                          [small]="true"
                          type="button"
                          [attr.aria-label]="'transactions.setBalanceOf' | transloco: { name: a.name }"
                          (click)="edit(a)"
                        >
                          {{ 'transactions.setBalance' | transloco }}
                        </button>
                        <button
                          uiButton="icon"
                          type="button"
                          [title]="'removal.removeAccount' | transloco"
                          [attr.aria-label]="'removal.removeNamed' | transloco: { name: a.name }"
                          (click)="picked.set({ kind: 'bank', id: a.id, name: a.name }); removing.set(true)"
                        >
                          <ui-icon name="trash" />
                        </button>
                      </span>
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </ui-table>
    </ui-card>

    <ui-dialog [heading]="'transactions.accountBalance' | transloco" [(open)]="open">
      @if (editing(); as a) {
        <form [uiForm]="form" (submitted)="save(a)">
          <p class="meta">
            {{ 'transactions.setBalanceText' | transloco: { name: a.name } }}
          </p>
          <div class="form-grid">
            <ui-field
              [label]="'transactions.balance' | transloco"
              [suffix]="a.currency === 'PLN' ? ('common.currency' | transloco) : a.currency"
            >
              <input
                uiInput
                name="balance"
                type="number"
                inputmode="decimal"
                step="0.01"
                required
                [(ngModel)]="balance"
              />
            </ui-field>
            <ui-field [label]="'transactions.asOfDay' | transloco"
              ><input uiInput name="balanceDate" type="date" required [(ngModel)]="date"
            /></ui-field>
          </div>
          <ui-actions
            ><button uiButton [busy]="form.busy()">
              {{ 'transactions.saveBalance' | transloco }}
            </button></ui-actions
          >
        </form>
      }
    </ui-dialog>
    @if (picked(); as t) {
      <app-remove-dialog [thing]="t" [(open)]="removing" (removed)="removed.emit()" />
    }
  `,
  styles: `
    .acts {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
    }
  `,
})
export class BankAccounts {
  protected readonly sort = new Sort();
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly accounts = input<BankAccount[]>([]);
  protected readonly anyChange = computed(() => this.accounts().some((a) => a.canChange));
  readonly changed = output();
  readonly removed = output();
  protected readonly picked = signal<Thing | null>(null);
  protected readonly removing = signal(false);

  protected readonly open = signal(false);
  protected readonly editing = signal<BankAccount | null>(null);
  protected readonly balance = signal<number | null>(null);
  protected readonly date = signal(today());

  protected detail(a: BankAccount): string {
    const text = a.cash
      ? tr('transactions.cashInline')
      : a.number
        ? `${a.bank} …${a.number.slice(-4)}`
        : a.bank;
    return text === a.name ? '' : text;
  }

  protected source(a: BankAccount): string {
    if (a.balance === null)
      return a.canChange ? tr('transactions.balanceMissing') : tr('transactions.balanceNone');
    const day = shortDay(a.balanceDate!);
    return a.balanceSource === 'file'
      ? tr('transactions.fromStatementOn', { day })
      : tr('transactions.typedOn', { day });
  }

  protected edit(a: BankAccount) {
    this.editing.set(a);
    this.balance.set(a.balance);
    this.date.set(today());
    this.form.reset();
    this.open.set(true);
  }

  protected async save(a: BankAccount) {
    const body = { balance: Number(this.balance()), balanceDate: this.date() };
    if (!(await this.form.run(() => this.api.patch(`bank/accounts/${a.id}`, body)))) return;
    this.open.set(false);
    this.changed.emit();
  }
}

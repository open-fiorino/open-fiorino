import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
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
  MoneyPipe,
  Pill,
  day,
  SortHead,
  Table,
  UiInput,
  UiNumber,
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
    Pill,
    RemoveDialog,
    RouterLink,
    Table,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card [heading]="'common.accounts' | transloco">
      <ui-table class="clickable">
        <table>
          <thead>
            <tr>
              <th scope="col" [uiSort]="sort" key="name">{{ 'common.account' | transloco }}</th>
              <th scope="col" class="right" [uiSort]="sort" key="balance">
                {{ 'transactions.balance' | transloco }}
              </th>
              <th scope="col">{{ 'transactions.balanceSource' | transloco }}</th>
            </tr>
          </thead>
          <tbody>
            @for (a of sort.rows(accounts()); track a.id) {
              <tr>
                <th scope="row" class="lead">
                  @if (a.canChange) {
                    <button class="open" type="button" (click)="edit(a)">{{ a.name }}</button>
                  } @else {
                    <a class="open" routerLink="/transactions" [queryParams]="{ account: a.id }">{{
                      a.name
                    }}</a>
                  }
                  @if (a.business) {
                    <ui-pill>{{ 'transactions.businessInline' | transloco }}</ui-pill>
                  }
                  <span class="sub">{{ detail(a) }}</span>
                </th>
                <td class="right" [attr.data-label]="'transactions.balance' | transloco">
                  <strong>{{ a.balance | money: '' : a.currency }}</strong>
                </td>
                <td [attr.data-label]="'transactions.balanceSource' | transloco">{{ source(a) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </ui-table>
    </ui-card>

    <ui-dialog [heading]="editing()?.name ?? ''" [(open)]="open">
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
                uiNumber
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
          <ui-actions>
            <button uiButton [busy]="form.busy()">{{ 'transactions.saveBalance' | transloco }}</button>
            <a uiButton="secondary" routerLink="/transactions" [queryParams]="{ account: a.id }">{{
              'common.transactions' | transloco
            }}</a>
            <button uiButton="link" type="button" (click)="remove(a)">
              {{ 'removal.removeAccount' | transloco }}
            </button>
          </ui-actions>
        </form>
      }
    </ui-dialog>
    @if (picked(); as t) {
      <app-remove-dialog [thing]="t" [(open)]="removing" (removed)="removed.emit()" />
    }
  `,
})
export class BankAccounts {
  protected readonly sort = new Sort();
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly accounts = input<BankAccount[]>([]);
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
    const on = day(a.balanceDate!);
    return a.balanceSource === 'file'
      ? tr('transactions.fromStatementOn', { day: on })
      : tr('transactions.typedOn', { day: on });
  }

  protected edit(a: BankAccount) {
    this.editing.set(a);
    this.balance.set(a.balance);
    this.date.set(today());
    this.form.reset();
    this.open.set(true);
  }

  protected remove(a: BankAccount) {
    this.open.set(false);
    this.picked.set({ kind: 'bank', id: a.id, name: a.name });
    this.removing.set(true);
  }

  protected async save(a: BankAccount) {
    const body = { balance: Number(this.balance()), balanceDate: this.date() };
    if (!(await this.form.run(() => this.api.patch(`bank/accounts/${a.id}`, body)))) return;
    this.open.set(false);
    this.changed.emit();
  }
}

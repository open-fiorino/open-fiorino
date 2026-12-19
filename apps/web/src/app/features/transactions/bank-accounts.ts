import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Card,
  Dialog,
  Field,
  Form,
  MoneyPipe,
  Pill,
  shortDay,
  Table,
  UiInput,
} from '../../ui';
import { today } from '../../core/today';
import { type BankAccount } from './model';

/** Bank accounts with their balance today; a balance can be typed in for a given day. */
@Component({
  selector: 'app-bank-accounts',
  imports: [Actions, Button, Card, Dialog, Field, Form, FormsModule, MoneyPipe, Pill, Table, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Konta">
      <ui-table>
        <table>
          <thead>
            <tr>
              <th scope="col">Konto</th>
              <th scope="col" class="right">Saldo</th>
              <th scope="col">Skąd saldo</th>
              @if (anyChange()) {
                <th scope="col"><span class="visually-hidden">Akcje</span></th>
              }
            </tr>
          </thead>
          <tbody>
            @for (a of accounts(); track a.id) {
              <tr>
                <th scope="row" class="lead">
                  {{ a.name }}
                  @if (a.business) {
                    <ui-pill>firmowe</ui-pill>
                  }
                  <span class="sub">{{ detail(a) }}</span>
                </th>
                <td class="right" data-label="Saldo">
                  <strong>{{ a.balance | money: '' : a.currency }}</strong>
                </td>
                <td data-label="Skąd saldo">{{ source(a) }}</td>
                @if (anyChange()) {
                  <td class="right">
                    @if (a.canChange) {
                      <button
                        uiButton="link"
                        [small]="true"
                        type="button"
                        [attr.aria-label]="'Ustaw saldo: ' + a.name"
                        (click)="edit(a)"
                      >
                        Ustaw saldo
                      </button>
                    }
                  </td>
                }
              </tr>
            }
          </tbody>
        </table>
      </ui-table>
    </ui-card>

    <ui-dialog heading="Saldo konta" [(open)]="open">
      @if (editing(); as a) {
        <form [uiForm]="form" (submitted)="save(a)">
          <p class="meta">
            {{ a.name }}: wpisz saldo z banku na koniec wybranego dnia. Późniejsze transakcje doliczymy same.
          </p>
          <div class="form-grid">
            <ui-field label="Saldo" [suffix]="a.currency === 'PLN' ? 'zł' : a.currency">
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
            <ui-field label="Na dzień"
              ><input uiInput name="balanceDate" type="date" required [(ngModel)]="date"
            /></ui-field>
          </div>
          <ui-actions><button uiButton [busy]="form.busy()">Zapisz saldo</button></ui-actions>
        </form>
      }
    </ui-dialog>
  `,
})
export class BankAccounts {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly accounts = input<BankAccount[]>([]);
  protected readonly anyChange = computed(() => this.accounts().some((a) => a.canChange));
  readonly changed = output();

  protected readonly open = signal(false);
  protected readonly editing = signal<BankAccount | null>(null);
  protected readonly balance = signal<number | null>(null);
  protected readonly date = signal(today());

  protected detail(a: BankAccount): string {
    const text = a.cash ? 'gotówka' : a.number ? `${a.bank} …${a.number.slice(-4)}` : a.bank;
    return text === a.name ? '' : text;
  }

  protected source(a: BankAccount): string {
    if (a.balance === null) return a.canChange ? 'brak, ustaw je' : 'brak';
    const day = shortDay(a.balanceDate!);
    return a.balanceSource === 'file' ? `z wyciągu na ${day}` : `wpisane na ${day}`;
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

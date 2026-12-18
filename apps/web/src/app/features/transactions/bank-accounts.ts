import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText } from '../../core/api';
import { Button, Card, Dialog, Field, MoneyPipe, Notice, shortDay, Table, UiInput } from '../../ui';
import { type BankAccount, today } from './model';

/** Bank accounts with their balance today; a balance can be typed in for a given day. */
@Component({
  selector: 'app-bank-accounts',
  imports: [Button, Card, Dialog, Field, FormsModule, MoneyPipe, Notice, Table, UiInput],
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
              <th scope="col"><span class="visually-hidden">Akcje</span></th>
            </tr>
          </thead>
          <tbody>
            @for (a of accounts(); track a.id) {
              <tr>
                <th scope="row" class="lead">
                  {{ a.name }}
                  <span class="sub">{{ detail(a) }}</span>
                </th>
                <td class="right" data-label="Saldo">
                  <strong>{{ a.balance | money: '' : a.currency }}</strong>
                </td>
                <td data-label="Skąd saldo">{{ source(a) }}</td>
                <td class="right">
                  <button
                    uiButton="link"
                    [small]="true"
                    type="button"
                    [attr.aria-label]="'Ustaw saldo: ' + a.name"
                    (click)="edit(a)"
                  >
                    Ustaw saldo
                  </button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </ui-table>
    </ui-card>

    <ui-dialog heading="Saldo konta" [(open)]="open">
      @if (editing(); as a) {
        <form class="stack" (ngSubmit)="save(a)">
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
                [(ngModel)]="balance"
              />
            </ui-field>
            <ui-field label="Na dzień"><input uiInput name="date" type="date" [(ngModel)]="date" /></ui-field>
          </div>
          @if (error()) {
            <ui-notice kind="error">{{ error() }}</ui-notice>
          }
          <div class="row"><button uiButton type="submit">Zapisz saldo</button></div>
        </form>
      }
    </ui-dialog>
  `,
})
export class BankAccounts {
  private readonly api = inject(Api);
  readonly accounts = input<BankAccount[]>([]);
  readonly changed = output();

  protected readonly open = signal(false);
  protected readonly editing = signal<BankAccount | null>(null);
  protected readonly balance = signal<number | null>(null);
  protected readonly date = signal(today());
  protected readonly error = signal('');

  protected detail(a: BankAccount): string {
    const text = a.cash ? 'gotówka' : a.number ? `${a.bank} …${a.number.slice(-4)}` : a.bank;
    return text === a.name ? '' : text;
  }

  protected source(a: BankAccount): string {
    if (a.balance === null) return 'brak, ustaw je';
    const day = shortDay(a.balanceDate!);
    return a.balanceSource === 'file' ? `z wyciągu na ${day}` : `wpisane na ${day}`;
  }

  protected edit(a: BankAccount) {
    this.editing.set(a);
    this.balance.set(a.balance);
    this.date.set(today());
    this.error.set('');
    this.open.set(true);
  }

  protected async save(a: BankAccount) {
    const balance = this.balance();
    if (balance === null || Number.isNaN(Number(balance))) {
      this.error.set('Wpisz saldo.');
      return;
    }
    try {
      await this.api.patch(`bank/accounts/${a.id}`, { balance: Number(balance), balanceDate: this.date() });
      this.open.set(false);
      this.changed.emit();
    } catch (e) {
      this.error.set(errorText(e));
    }
  }
}

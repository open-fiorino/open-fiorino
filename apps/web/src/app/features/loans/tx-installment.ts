import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorText, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Details, Field, Form, monthName, MoneyPipe, Notice, UiInput } from '../../ui';
import type { Payment } from './model';

interface Answer {
  payment: (Payment & { loanId: number; name: string; canChange: boolean }) | null;
  loans: { id: number; name: string }[];
}

/**
 * The loan installment a bank transaction paid: its principal and interest with a link to the loan.
 * A person who may write can point a transaction at a loan or say it is not its installment.
 */
@Component({
  selector: 'app-tx-installment',
  imports: [Actions, Button, Details, Field, Form, FormsModule, MoneyPipe, Notice, RouterLink, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (answer.hasValue() && answer.value(); as a) {
      @if (a.payment; as p) {
        <section class="loan" aria-labelledby="tx-loan">
          <h3 id="tx-loan">Rata kredytu</h3>
          <p>
            <a [routerLink]="['/kredyty', p.loanId]">{{ p.name }}</a>, rata {{ p.n }} za {{ monthName(p.due)
            }}{{ p.pinned ? ', wskazana ręcznie' : '' }}
          </p>
          <dl>
            <dt>Kapitał</dt>
            <dd class="num">{{ p.principal | money }}</dd>
            <dt>Odsetki</dt>
            <dd class="num">{{ p.interest | money }}</dd>
            <dt>Rata z harmonogramu</dt>
            <dd class="num">{{ p.payment | money }}</dd>
          </dl>
          @if (error()) {
            <ui-notice kind="error">{{ error() }}</ui-notice>
          }
          @if (canWrite() && p.canChange) {
            <button uiButton="link" [small]="true" type="button" (click)="unpin(p.loanId)">
              To nie jest rata tego kredytu
            </button>
          }
        </section>
      } @else if (canWrite() && a.loans.length) {
        <ui-details label="To rata kredytu?">
          <form [uiForm]="form" (submitted)="pin()">
            <ui-field label="Kredyt" hint="Rata z miesiąca tej transakcji dostanie ją jako zapłatę.">
              <select uiInput name="loanId" required [(ngModel)]="loanId">
                <option [ngValue]="null" disabled>Wybierz</option>
                @for (l of a.loans; track l.id) {
                  <option [ngValue]="l.id">{{ l.name }}</option>
                }
              </select>
            </ui-field>
            <ui-actions>
              <button uiButton="secondary" [busy]="form.busy()">Wskaż jako ratę</button>
            </ui-actions>
          </form>
        </ui-details>
      }
    }
  `,
  styles: `
    .loan {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    h3 {
      margin: 0;
      font-size: 1rem;
    }
    p {
      margin: 0;
      overflow-wrap: anywhere;
    }
    dl {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      gap: 6px 16px;
      margin: 0;
    }
    dt {
      color: var(--text-2);
    }
    dd {
      margin: 0;
    }
    button {
      align-self: flex-start;
    }
  `,
})
export class TxInstallment {
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly form = new Submit();
  protected readonly monthName = monthName;
  readonly txId = input.required<number>();
  /** Fired after the person pinned or unpinned the transaction. */
  readonly changed = output<string>();

  protected readonly loanId = signal<number | null>(null);
  protected readonly error = signal('');
  protected readonly answer = get<Answer>(() => ({ url: `loans/payment/${this.txId()}` }));

  protected async pin() {
    const id = this.loanId();
    if (!(await this.form.run(() => this.api.post(`loans/${id}/payments`, { txId: this.txId() })))) return;
    this.answer.reload();
    this.changed.emit('Zapisane. Transakcja jest ratą kredytu.');
  }

  protected async unpin(loanId: number) {
    this.error.set('');
    try {
      await this.api.delete(`loans/${loanId}/payments/${this.txId()}`);
      this.answer.reload();
      this.changed.emit('Zapisane. Ta transakcja nie jest już ratą.');
    } catch (x) {
      this.error.set(errorText(x));
    }
  }
}

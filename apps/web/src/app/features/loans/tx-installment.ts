import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api, errorText, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Details,
  Field,
  Form,
  monthName,
  MoneyPipe,
  Notice,
  UiInput,
  Facts,
} from '../../ui';
import type { Payment } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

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
  imports: [
    TranslocoPipe,
    Facts,
    Actions,
    Button,
    Details,
    Field,
    Form,
    FormsModule,
    MoneyPipe,
    Notice,
    RouterLink,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (answer.hasValue() && answer.value(); as a) {
      @if (a.payment; as p) {
        <section class="loan" aria-labelledby="tx-loan">
          <h3 id="tx-loan">{{ 'loans.loanInstallment' | transloco }}</h3>
          <p>
            <a [routerLink]="['/loans', p.loanId]">{{ p.name }}</a>{{
              'loans.ofLoanInstallment'
                | transloco
                  : {
                      n: p.n,
                      due: monthName(p.due),
                      more: p.pinned ? ('loans.pointedByHandSuffix' | transloco) : '',
                    }
            }}
          </p>
          <dl uiFacts>
            <dt>{{ 'loans.principal' | transloco }}</dt>
            <dd class="num">{{ p.principal | money }}</dd>
            <dt>{{ 'common.interest' | transloco }}</dt>
            <dd class="num">{{ p.interest | money }}</dd>
            <dt>{{ 'loans.scheduledInstallment' | transloco }}</dt>
            <dd class="num">{{ p.payment | money }}</dd>
          </dl>
          @if (error()) {
            <ui-notice kind="error">{{ error() }}</ui-notice>
          }
          @if (canWrite() && p.canChange) {
            <button uiButton="link" [small]="true" type="button" (click)="unpin(p.loanId)">
              {{ 'loans.notThisLoan' | transloco }}
            </button>
          }
        </section>
      } @else if (canWrite() && a.loans.length) {
        <ui-details [label]="'loans.isInstallment' | transloco">
          <form [uiForm]="form" (submitted)="pin()">
            <ui-field [label]="'common.loan' | transloco" [hint]="'loans.isInstallmentText' | transloco">
              <select uiInput name="loanId" required [(ngModel)]="loanId">
                <option [ngValue]="null" disabled>{{ 'loans.choose' | transloco }}</option>
                @for (l of a.loans; track l.id) {
                  <option [ngValue]="l.id">{{ l.name }}</option>
                }
              </select>
            </ui-field>
            <ui-actions>
              <button uiButton="secondary" [busy]="form.busy()">
                {{ 'loans.pointAsInstallment' | transloco }}
              </button>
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
      font-size: var(--type-base);
    }
    p {
      margin: 0;
      overflow-wrap: anywhere;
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
    this.changed.emit(tr('loans.linkSaved'));
  }

  protected async unpin(loanId: number) {
    this.error.set('');
    try {
      await this.api.delete(`loans/${loanId}/payments/${this.txId()}`);
      this.answer.reload();
      this.changed.emit(tr('loans.linkRemoved'));
    } catch (x) {
      this.error.set(errorText(x));
    }
  }
}

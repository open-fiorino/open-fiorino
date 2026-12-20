import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { Api, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Field, Form, Notice, plural, shortDay, UiInput } from '../../ui';
import { tr } from '../../core/i18n';
import type { LoanSummary } from '../loans/model';
import { type History, ReadHistory } from '../loans/read-history';

/** The history of a loan dropped in Import: which loan it is, or a new one started from it. */
@Component({
  selector: 'app-loan-file',
  imports: [TranslocoPipe, Actions, Button, Field, Form, FormsModule, Notice, RouterLink, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (done(); as d) {
      <ui-notice kind="success">
        {{ 'import.loanSaved' | transloco: { name: d.name } }}
        <a [routerLink]="['/loans', d.id]" [queryParams]="{ view: 'schedule' }">{{
          'import.seeLoan' | transloco
        }}</a>
      </ui-notice>
    } @else {
      <ui-notice kind="success">
        <strong>{{ file() }}</strong><br />{{ summary() }}
      </ui-notice>
      @if (canWrite() || mine().length) {
        <form [uiForm]="form" (submitted)="save()">
          <ui-field [label]="'import.whichLoan' | transloco" [hint]="'import.whichLoanHint' | transloco">
            <select uiInput name="loan" [(ngModel)]="loan">
              @if (canWrite()) {
                <option [ngValue]="null">{{ 'import.newLoan' | transloco }}</option>
              }
              @for (l of mine(); track l.id) {
                <option [ngValue]="l.id">{{ l.name }}</option>
              }
            </select>
          </ui-field>
          <ui-actions>
            <button uiButton [busy]="form.busy()">
              {{ (loan() === null ? 'import.startLoan' : 'import.addToLoan') | transloco }}
            </button>
            <button uiButton="link" type="button" (click)="cancelled.emit()">
              {{ 'common.cancel' | transloco }}
            </button>
          </ui-actions>
        </form>
      } @else {
        <ui-notice kind="warning">{{ 'import.noLoanYet' | transloco }}</ui-notice>
        <ui-actions>
          <button uiButton="secondary" type="button" (click)="cancelled.emit()">
            {{ 'common.cancel' | transloco }}
          </button>
        </ui-actions>
      }
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    ui-field {
      max-width: 380px;
      margin-bottom: 16px;
    }
  `,
})
export class LoanFile {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly read = inject(ReadHistory);
  protected readonly form = new Submit();
  readonly file = input.required<string>();
  readonly history = input.required<History>();
  readonly cancelled = output();
  readonly saved = output();

  private readonly loans = get<LoanSummary[]>(() => ({ url: 'loans' }));
  protected readonly mine = computed(() => (this.loans.value() ?? []).filter((l) => l.canUpload));
  protected readonly canWrite = inject(Auth).canWrite;
  /** Null: a new loan, which only an administrator adds. */
  protected readonly loan = linkedSignal<number | null>(() =>
    this.canWrite() ? null : (this.mine()[0]?.id ?? null),
  );
  protected readonly done = signal<{ id: number; name: string } | null>(null);

  protected readonly summary = computed(() => {
    const h = this.history();
    const days = [...h.payouts, ...h.costs, ...h.installments].map((x) => x.date).sort();
    return tr('import.loanSummary', {
      payouts: plural(h.payouts.length, 'import.payoutCount'),
      installments: plural(h.installments.length, 'loans.installmentCountOf'),
      from: shortDay(days[0]!),
      to: shortDay(days.at(-1)!),
    });
  });

  protected async save() {
    const id = this.loan();
    if (id === null) {
      this.read.history.set(this.history());
      await this.router.navigate(['/loans/new']);
      return;
    }
    const body = { installments: this.history().installments };
    if (!(await this.form.run(() => this.api.put(`loans/${id}/history`, body)))) return;
    this.done.set({ id, name: this.mine().find((l) => l.id === id)!.name });
    this.saved.emit();
  }
}

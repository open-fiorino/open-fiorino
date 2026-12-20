import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, Segmented, UiInput } from '../../ui';
import { type Effect, EFFECTS } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

type Kind = 'overpayment' | 'rate' | 'balance';

/** Records an overpayment or a change of the interest rate. */
@Component({
  selector: 'app-loan-event-dialog',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'loans.saveChange' | transloco" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <ui-segmented [label]="'loans.whatChanged' | transloco" [options]="kinds" [(value)]="type" />
        <div class="form-grid">
          <ui-field [label]="'common.date' | transloco" [hint]="hints[type()]">
            <input uiInput type="date" name="date" required [(ngModel)]="date" />
          </ui-field>
          @if (type() === 'overpayment') {
            <ui-field
              [label]="'loans.overpaymentAmount' | transloco"
              [suffix]="'common.currency' | transloco"
            >
              <input
                uiInput
                type="number"
                name="amount"
                min="0"
                step="0.01"
                inputmode="decimal"
                required
                [(ngModel)]="amount"
              />
            </ui-field>
          } @else if (type() === 'balance') {
            <ui-field
              [label]="'loans.bankBalance' | transloco"
              [suffix]="'common.currency' | transloco"
              [hint]="'loans.bankBalanceHint' | transloco"
            >
              <input
                uiInput
                type="number"
                name="amount"
                min="0.01"
                step="0.01"
                inputmode="decimal"
                required
                [(ngModel)]="amount"
              />
            </ui-field>
          } @else {
            <ui-field
              [label]="'loans.newRate' | transloco"
              suffix="%"
              [hint]="'loans.newRateHint' | transloco"
            >
              <input
                uiInput
                type="number"
                name="rate"
                min="0"
                max="100"
                step="0.01"
                inputmode="decimal"
                required
                [(ngModel)]="rate"
              />
            </ui-field>
          }
        </div>
        @if (type() === 'overpayment') {
          <div class="stack effect">
            <ui-segmented
              [label]="'loans.overpaymentEffect' | transloco"
              [options]="effects"
              [(value)]="effect"
            />
            <p class="meta">
              {{
                effect() === 'shorter' ? ('loans.shorterText' | transloco) : ('loans.lowerText' | transloco)
              }}
            </p>
          </div>
        } @else if (type() === 'balance') {
          <p class="meta">{{ 'loans.balanceExplained' | transloco }}</p>
        } @else {
          <p class="meta">{{ 'loans.recalculated' | transloco }}</p>
        }
        <ui-actions
          ><button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button></ui-actions
        >
      </form>
    </ui-dialog>
  `,
  styles: `
    .effect {
      gap: 8px;
    }
  `,
})
export class LoanEventDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly loanId = input.required<number>();
  readonly open = model(false);
  readonly start = input<Kind>('overpayment');
  readonly saved = output();

  protected readonly kinds: { value: Kind; label: string }[] = [
    { value: 'overpayment', label: tr('loans.overpayment') },
    { value: 'rate', label: tr('loans.rate') },
    { value: 'balance', label: tr('loans.bankBalance') },
  ];
  protected readonly hints: Record<Kind, string> = {
    overpayment: tr('loans.depositDay'),
    rate: tr('loans.validFrom'),
    balance: tr('loans.balanceDay'),
  };
  protected readonly effects = EFFECTS;
  protected readonly type = signal<Kind>('overpayment');
  protected readonly date = signal('');
  protected readonly amount = signal<number | null>(null);
  protected readonly rate = signal<number | null>(null);
  protected readonly effect = signal<Effect>('shorter');

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.form.reset();
      this.type.set(this.start());
    });
  }

  protected async save() {
    const [type, date] = [this.type(), this.date()];
    const body =
      type === 'overpayment'
        ? { type, date, amount: this.amount(), effect: this.effect() }
        : type === 'balance'
          ? { type, date, amount: this.amount() }
          : { type, date, rate: this.rate() };
    if (!(await this.form.run(() => this.api.post(`loans/${this.loanId()}/events`, body)))) return;
    this.open.set(false);
    this.amount.set(null);
    this.rate.set(null);
    this.saved.emit();
  }
}

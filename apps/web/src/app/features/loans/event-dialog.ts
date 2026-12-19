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

type Kind = 'overpayment' | 'rate' | 'balance';

/** Records an overpayment or a change of the interest rate. */
@Component({
  selector: 'app-loan-event-dialog',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Zapisz zmianę w kredycie" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <ui-segmented label="Co się zmieniło" [options]="kinds" [(value)]="type" />
        <div class="form-grid">
          <ui-field label="Data" [hint]="hints[type()]">
            <input uiInput type="date" name="date" required [(ngModel)]="date" />
          </ui-field>
          @if (type() === 'overpayment') {
            <ui-field label="Kwota nadpłaty" suffix="zł">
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
            <ui-field label="Saldo z banku" suffix="zł" hint="Kapitał do spłaty z aplikacji banku">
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
            <ui-field label="Nowe oprocentowanie" suffix="%" hint="Roczne, razem z marżą">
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
            <ui-segmented label="Skutek nadpłaty" [options]="effects" [(value)]="effect" />
            <p class="meta">
              {{
                effect() === 'shorter'
                  ? 'Rata zostaje taka sama, kredyt skończy się wcześniej.'
                  : 'Koniec zostaje ten sam, rata będzie niższa.'
              }}
            </p>
          </div>
        } @else if (type() === 'balance') {
          <p class="meta">Saldo zastępuje nasze wyliczenie; ratę przeliczamy na liczbę rat, która została.</p>
        } @else {
          <p class="meta">Ratę przeliczamy na liczbę rat, która została.</p>
        }
        <ui-actions><button uiButton [busy]="form.busy()">Zapisz</button></ui-actions>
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
  readonly saved = output();

  protected readonly kinds: { value: Kind; label: string }[] = [
    { value: 'overpayment', label: 'Nadpłata' },
    { value: 'rate', label: 'Oprocentowanie' },
    { value: 'balance', label: 'Saldo z banku' },
  ];
  protected readonly hints: Record<Kind, string> = {
    overpayment: 'Dzień wpłaty',
    rate: 'Od kiedy obowiązuje',
    balance: 'Dzień, z którego jest saldo',
  };
  protected readonly effects = EFFECTS;
  protected readonly type = signal<Kind>('overpayment');
  protected readonly date = signal('');
  protected readonly amount = signal<number | null>(null);
  protected readonly rate = signal<number | null>(null);
  protected readonly effect = signal<Effect>('shorter');

  constructor() {
    effect(() => {
      if (this.open()) this.form.reset();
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

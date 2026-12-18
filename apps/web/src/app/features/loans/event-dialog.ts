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
import { Api, errorText } from '../../core/api';
import { Button, Dialog, Field, Notice, Segmented, UiInput } from '../../ui';
import { type Effect, EFFECTS } from './model';

type Kind = 'overpayment' | 'rate';

/** Records an overpayment or a change of the interest rate. */
@Component({
  selector: 'app-loan-event-dialog',
  imports: [Button, Dialog, Field, FormsModule, Notice, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Zapisz zmianę w kredycie" [(open)]="open">
      <form class="stack" (ngSubmit)="save()">
        <ui-segmented label="Co się zmieniło" [options]="kinds" [(value)]="type" />
        <div class="form-grid">
          <ui-field label="Data" [hint]="type() === 'overpayment' ? 'Dzień wpłaty' : 'Od kiedy obowiązuje'">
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
        } @else {
          <p class="meta">Ratę przeliczamy na liczbę rat, która została.</p>
        }
        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }
        <button uiButton [busy]="busy()" [disabled]="busy()">Zapisz</button>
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
  readonly loanId = input.required<number>();
  readonly open = model(false);
  readonly saved = output();

  protected readonly kinds: { value: Kind; label: string }[] = [
    { value: 'overpayment', label: 'Nadpłata' },
    { value: 'rate', label: 'Oprocentowanie' },
  ];
  protected readonly effects = EFFECTS;
  protected readonly type = signal<Kind>('overpayment');
  protected readonly date = signal('');
  protected readonly amount = signal<number | null>(null);
  protected readonly rate = signal<number | null>(null);
  protected readonly effect = signal<Effect>('shorter');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  constructor() {
    effect(() => {
      if (this.open()) this.error.set('');
    });
  }

  protected async save() {
    this.busy.set(true);
    this.error.set('');
    const body =
      this.type() === 'overpayment'
        ? { type: 'overpayment', date: this.date(), amount: this.amount(), effect: this.effect() }
        : { type: 'rate', date: this.date(), rate: this.rate() };
    try {
      await this.api.post(`loans/${this.loanId()}/events`, body);
      this.open.set(false);
      this.amount.set(null);
      this.rate.set(null);
      this.saved.emit();
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}

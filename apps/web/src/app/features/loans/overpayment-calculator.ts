import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { errorText, get } from '../../core/api';
import {
  Button,
  Field,
  Form,
  FormState,
  MoneyPipe,
  month,
  Notice,
  plural,
  Segmented,
  Stat,
  UiInput,
} from '../../ui';
import { type Effect, EFFECTS, type Simulation } from './model';

interface Ask {
  amount: number;
  monthly: boolean;
  effect: Effect;
}

/** What an overpayment would give. Asks the server, saves nothing. */
@Component({
  selector: 'app-overpayment-calculator',
  imports: [Button, Field, Form, FormsModule, MoneyPipe, Notice, Segmented, Stat, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [uiForm]="form" (submitted)="count()">
      <div class="controls">
        <ui-field label="Kwota nadpłaty" suffix="zł">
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
        <ui-segmented label="Jak często" [options]="often" [(value)]="monthly" />
        <ui-segmented label="Skutek nadpłaty" [options]="effects" [(value)]="effect" />
        <button uiButton="secondary">Policz</button>
      </div>
    </form>
    @if (result.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
    @if (outcome(); as o) {
      <div class="stats" aria-live="polite">
        <ui-stat label="Mniej odsetek" tone="up">{{ o.savedInterest | money: 'sign' }}</ui-stat>
        @if (o.effect === 'shorter') {
          <ui-stat label="Koniec spłaty" [note]="o.fewer">{{ o.end }}</ui-stat>
        } @else {
          <ui-stat label="Nowa rata" [note]="'teraz ' + (o.before.payment | money)">{{
            o.after.payment | money
          }}</ui-stat>
        }
        <ui-stat label="Nadpłaty razem" [note]="o.monthly ? 'co miesiąc do końca' : 'jednorazowo'">{{
          o.paid | money
        }}</ui-stat>
      </div>
    }
    <p class="meta">Wynik jest tylko podglądem: kredyt i harmonogram zostają bez zmian.</p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: 12px;
    }
    .controls ui-field {
      flex: 1 1 180px;
      max-width: 240px;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 16px 22px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    @media (max-width: 760px) {
      .controls ui-field {
        max-width: none;
      }
    }
  `,
})
export class OverpaymentCalculator {
  protected readonly form = new FormState();
  readonly loanId = input.required<number>();

  protected readonly errorText = errorText;
  protected readonly often = [
    { value: false, label: 'Jednorazowo' },
    { value: true, label: 'Co miesiąc' },
  ];
  protected readonly effects = EFFECTS;
  protected readonly amount = signal<number | null>(null);
  protected readonly monthly = signal(false);
  protected readonly effect = signal<Effect>('shorter');

  private readonly ask = signal<Ask | null>(null);
  protected readonly result = get<Simulation>(() => {
    const a = this.ask();
    return a ? { url: `loans/${this.loanId()}/simulate`, query: { ...a } } : undefined;
  });
  protected readonly outcome = computed(() => {
    const a = this.ask();
    if (!a || !this.result.hasValue()) return null;
    const r = this.result.value();
    return {
      ...r,
      ...a,
      end: r.after.end ? month(r.after.end) : '–',
      fewer: r.fewerMonths > 0 ? `o ${plural(r.fewerMonths, 'ratę', 'raty', 'rat')} wcześniej` : 'bez zmian',
      paid: r.after.overpayments - r.before.overpayments,
    };
  });

  protected count() {
    const amount = this.amount();
    if (!amount) return;
    this.ask.set({ amount, monthly: this.monthly(), effect: this.effect() });
  }
}

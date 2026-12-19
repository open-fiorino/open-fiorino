import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { errorText, get } from '../../core/api';
import {
  Button,
  day,
  Field,
  Form,
  FormState,
  MoneyPipe,
  month,
  Notice,
  plural,
  quantity,
  Segmented,
  Stat,
  UiInput,
} from '../../ui';
import { type Effect, EFFECTS, rateGap, type Simulation } from './model';

interface Ask {
  amount: number;
  monthly: boolean;
  effect: Effect;
  from: string | null;
}

const nextDay = (iso: string) => new Date(Date.parse(iso) + 86_400_000).toISOString().slice(0, 10);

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
        @if (whens(); as w) {
          <ui-segmented label="Kiedy" [options]="w" [(value)]="when" />
        }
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
        @if (feePercent()) {
          <ui-stat label="Opłata banku" [note]="o.fee ? feeNote() : 'bez opłaty'">{{
            o.fee | money
          }}</ui-stat>
          <ui-stat label="Na czysto" note="mniej odsetek minus opłata" [tone]="o.net < 0 ? 'down' : 'up'">{{
            o.net | money: 'sign'
          }}</ui-stat>
        }
      </div>
    }
    <p class="meta">Wynik jest tylko podglądem: kredyt i harmonogram zostają bez zmian.</p>

    <div class="compare">
      <h3>Nadpłata czy inwestycja?</h3>
      <ui-field label="Porównaj ze stopą" suffix="%" hint="Obligacje, lokata albo własne założenie, rocznie">
        <input
          uiInput
          type="number"
          name="other"
          min="0"
          max="100"
          step="0.01"
          inputmode="decimal"
          [(ngModel)]="other"
        />
      </ui-field>
      @if (comparison(); as c) {
        <div class="stats" aria-live="polite">
          <ui-stat label="Nadpłata" [note]="c.loanNote">{{ c.loan }}</ui-stat>
          <ui-stat label="Inna stopa" note="przed podatkiem od zysków">{{ c.other }}</ui-stat>
        </div>
        <p>{{ c.text }}</p>
      }
      <p class="meta">
        To porównanie stóp, nie rada inwestycyjna. Nadpłata daje pewną oszczędność odsetek, a zysk z
        inwestycji pomniejsza podatek i może być niższy, niż zakładasz.
      </p>
    </div>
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
    .compare {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    .compare h3 {
      margin: 0;
      font-size: 1rem;
    }
    .compare ui-field {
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
  readonly today = input.required<string>();
  /** Rate of the next installment and, for a variable rate, the one assumed later. */
  readonly rate = input.required<number>();
  readonly forecast = input<number | null>(null);
  readonly feePercent = input<number | null>(null);
  readonly feeUntil = input<string | null>(null);

  protected readonly errorText = errorText;
  protected readonly often = [
    { value: false, label: 'Jednorazowo' },
    { value: true, label: 'Co miesiąc' },
  ];
  protected readonly effects = EFFECTS;
  protected readonly amount = signal<number | null>(null);
  protected readonly monthly = signal(false);
  protected readonly effect = signal<Effect>('shorter');
  protected readonly when = signal<'now' | 'after'>('now');
  protected readonly other = signal<number | null>(null);

  protected readonly whens = computed(() => {
    const until = this.feeUntil();
    if (!this.feePercent() || !until || until < this.today()) return null;
    return [
      { value: 'now' as const, label: 'Teraz' },
      { value: 'after' as const, label: `Po ${day(until)}` },
    ];
  });
  protected readonly feeNote = computed(() => `${quantity(this.feePercent() ?? 0)}% nadpłacanej kwoty`);
  protected readonly comparison = computed(() => {
    const other = this.other();
    if (other === null) return null;
    const [rate, later] = [this.rate(), this.forecast()];
    const gap = rateGap(rate, other);
    const pts = `${quantity(Math.abs(gap))} pkt proc.`;
    return {
      loan: `${quantity(rate)}%`,
      loanNote:
        later !== null && later !== rate
          ? `oprocentowanie kredytu, w prognozie ${quantity(later)}%`
          : 'oprocentowanie kredytu',
      other: `${quantity(other)}%`,
      text:
        gap > 0
          ? `Oprocentowanie kredytu jest wyższe o ${pts}`
          : gap < 0
            ? `Inna stopa jest wyższa o ${pts}`
            : 'Obie stopy są równe.',
    };
  });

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
    const until = this.whens() && this.when() === 'after' ? this.feeUntil() : null;
    this.ask.set({
      amount,
      monthly: this.monthly(),
      effect: this.effect(),
      from: until ? nextDay(until) : null,
    });
  }
}

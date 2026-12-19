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
  Stats,
} from '../../ui';
import { type Effect, EFFECTS, rateGap, type Simulation } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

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
  imports: [
    TranslocoPipe,
    Stats,
    Button,
    Field,
    Form,
    FormsModule,
    MoneyPipe,
    Notice,
    Segmented,
    Stat,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [uiForm]="form" (submitted)="count()">
      <div class="controls">
        <ui-field [label]="'loans.overpaymentAmount' | transloco" [suffix]="'common.currency' | transloco">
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
        <ui-segmented [label]="'loans.howOften' | transloco" [options]="often" [(value)]="monthly" />
        <ui-segmented
          [label]="'loans.overpaymentEffect' | transloco"
          [options]="effects"
          [(value)]="effect"
        />
        @if (whens(); as w) {
          <ui-segmented [label]="'loans.when' | transloco" [options]="w" [(value)]="when" />
        }
        <button uiButton="secondary">{{ 'loans.calculate' | transloco }}</button>
      </div>
    </form>
    @if (result.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
    @if (outcome(); as o) {
      <ui-stats aria-live="polite">
        <ui-stat [label]="'loans.interestLess' | transloco" tone="up">{{
          o.savedInterest | money: 'sign'
        }}</ui-stat>
        @if (o.effect === 'shorter') {
          <ui-stat [label]="'loans.payoffEnd' | transloco" [note]="o.fewer">{{ o.end }}</ui-stat>
        } @else {
          <ui-stat
            [label]="'loans.newInstallment' | transloco"
            [note]="'loans.nowIs' | transloco: { payment: (o.before.payment | money) }"
            >{{ o.after.payment | money }}</ui-stat
          >
        }
        <ui-stat
          [label]="'loans.overpaymentsTotal' | transloco"
          [note]="o.monthly ? ('loans.monthlyToEnd' | transloco) : ('loans.once' | transloco)"
          >{{ o.paid | money }}</ui-stat
        >
        @if (feePercent()) {
          <ui-stat
            [label]="'loans.bankFee' | transloco"
            [note]="o.fee ? feeNote() : ('loans.noFee' | transloco)"
            >{{ o.fee | money }}</ui-stat
          >
          <ui-stat
            [label]="'loans.net' | transloco"
            [note]="'loans.netNote' | transloco"
            [tone]="o.net < 0 ? 'down' : 'up'"
            >{{ o.net | money: 'sign' }}</ui-stat
          >
        }
      </ui-stats>
    }
    <p class="meta">{{ 'loans.previewOnly' | transloco }}</p>

    <div class="compare">
      <h3>{{ 'loans.overpayOrInvest' | transloco }}</h3>
      <ui-field
        [label]="'loans.compareRate' | transloco"
        suffix="%"
        [hint]="'loans.compareRateHint' | transloco"
      >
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
        <ui-stats aria-live="polite">
          <ui-stat [label]="'loans.overpayment' | transloco" [note]="c.loanNote">{{ c.loan }}</ui-stat>
          <ui-stat [label]="'loans.otherRate' | transloco" [note]="'loans.beforeTax' | transloco">{{
            c.other
          }}</ui-stat>
        </ui-stats>
        <p>{{ c.text }}</p>
      }
      <p class="meta">
        {{ 'loans.compareExplained' | transloco }}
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
      font-size: var(--type-base);
    }
    .compare ui-field {
      max-width: 240px;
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
    { value: false, label: tr('loans.optionOnce') },
    { value: true, label: tr('loans.optionMonthly') },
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
      { value: 'now' as const, label: tr('loans.optionNow') },
      { value: 'after' as const, label: tr('loans.optionAfter', { until: day(until) }) },
    ];
  });
  protected readonly feeNote = computed(() =>
    tr('loans.feeOf', { feePercent: quantity(this.feePercent() ?? 0) }),
  );
  protected readonly comparison = computed(() => {
    const other = this.other();
    if (other === null) return null;
    const [rate, later] = [this.rate(), this.forecast()];
    const gap = rateGap(rate, other);
    const pts = tr('loans.points', { gap: quantity(Math.abs(gap)) });
    return {
      loan: `${quantity(rate)}%`,
      loanNote:
        later !== null && later !== rate
          ? tr('loans.loanRateForecast', { later: quantity(later) })
          : tr('loans.loanRate'),
      other: `${quantity(other)}%`,
      text:
        gap > 0
          ? tr('loans.loanRateHigher', { pts })
          : gap < 0
            ? tr('loans.otherRateHigher', { pts })
            : tr('loans.ratesEqual'),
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
      fewer:
        r.fewerMonths > 0
          ? tr('loans.earlierBy', { count: plural(r.fewerMonths, 'loans.installmentsAccusative') })
          : tr('loans.noChange'),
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

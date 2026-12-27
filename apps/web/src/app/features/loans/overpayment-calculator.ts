import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { errorText, get } from '../../core/api';
import {
  CompareBars,
  type CompareRow,
  day,
  Details,
  Field,
  Form,
  FormState,
  Legend,
  type LegendItem,
  money,
  MoneyPipe,
  month,
  Notice,
  plural,
  quantity,
  Segmented,
  Stat,
  Stats,
  TimeChart,
  UiInput,
  UiNumber,
} from '../../ui';
import {
  afterTax,
  beforeTax,
  type Effect,
  EFFECTS,
  type Lines,
  rateGap,
  type SavingRates,
  type Simulation,
} from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

interface Ask {
  amount: number;
  monthly: boolean;
  effect: Effect;
  from: string | null;
  /** Percent a year the money would earn elsewhere, before tax. */
  saving: number;
}

const endOf = (iso: string | null) => (iso ? month(iso) : '–');
const percentText = (x: number) => `${quantity(x)}%`;

const nextDay = (iso: string) => new Date(Date.parse(iso) + 86_400_000).toISOString().slice(0, 10);

/** Overpay or put aside: what an overpayment changes, and what the same money would earn. Saves nothing. */
@Component({
  selector: 'app-overpayment-calculator',
  imports: [
    TranslocoPipe,
    Stats,
    CompareBars,
    Details,
    Field,
    Legend,
    TimeChart,
    Form,
    FormsModule,
    MoneyPipe,
    Notice,
    Segmented,
    Stat,
    UiInput,
    UiNumber,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (verdict(); as v) {
      <p class="verdict" data-testid="verdict">
        <strong>{{ v.head }}</strong> {{ v.why }}
      </p>
    }
    <form [uiForm]="form">
      <div class="controls">
        <div class="amount">
          <ui-field [label]="'loans.overpaymentAmount' | transloco" [suffix]="'common.currency' | transloco">
            <input
              uiInput
              uiNumber
              name="amount"
              min="0.01"
              step="0.01"
              inputmode="decimal"
              required
              [(ngModel)]="amount"
            />
          </ui-field>
          <input
            type="range"
            name="slider"
            min="0"
            [max]="top()"
            [step]="monthly() ? 50 : 500"
            [attr.aria-label]="'loans.amountSlider' | transloco"
            [ngModel]="amount() ?? 0"
            (ngModelChange)="amount.set($event || null)"
          />
        </div>
        <ui-segmented
          [label]="'loans.howOften' | transloco"
          [options]="often"
          [value]="monthly()"
          (valueChange)="setOften($event)"
        />
        <ui-segmented
          [label]="'loans.overpaymentEffect' | transloco"
          [options]="effects"
          [(value)]="effect"
        />
        @if (whens(); as w) {
          <ui-segmented [label]="'loans.when' | transloco" [options]="w" [(value)]="when" />
        }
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

      <section>
        <h3>{{ 'loans.debtOverTime' | transloco }}</h3>
        <ui-time-chart
          [label]="'loans.debtOverTime' | transloco"
          [name]="'loans.withOverpayments' | transloco"
          [neutral]="true"
          [dates]="o.lines.dates"
          [values]="o.lines.after"
          [reference]="o.lines.before"
          [referenceName]="'loans.withoutOverpayments' | transloco"
          [format]="plain"
          [height]="240"
        />
        <ui-legend [items]="o.debtLegend" />
      </section>
    }

    <section>
      <h3>{{ 'loans.ratesCompared' | transloco }}</h3>
      <ui-compare-bars
        [label]="'loans.ratesCompared' | transloco"
        [rows]="bars()"
        [previousName]="'loans.beforeTaxMark' | transloco"
        [format]="percentText"
      />
      <p class="meta">{{ 'loans.neededRate' | transloco: { rate: needed() } }}</p>
      <div class="controls">
        <ui-field [label]="'loans.depositRate' | transloco" suffix="%" [hint]="source('deposit')">
          <input
            uiInput
            uiNumber
            name="deposit"
            min="0"
            max="30"
            step="0.01"
            inputmode="decimal"
            [(ngModel)]="deposit"
          />
        </ui-field>
        <ui-field [label]="'loans.bondRate' | transloco" suffix="%" [hint]="source('bond')">
          <input
            uiInput
            uiNumber
            name="bond"
            min="0"
            max="30"
            step="0.01"
            inputmode="decimal"
            [(ngModel)]="bond"
          />
        </ui-field>
      </div>
    </section>

    @if (outcome(); as o) {
      <section>
        <h3>{{ 'loans.sameMoney' | transloco }}</h3>
        <ui-segmented [label]="'loans.compareWith' | transloco" [options]="ways" [(value)]="way" />
        <ui-time-chart
          [label]="'loans.sameMoney' | transloco"
          [name]="'loans.overpaying' | transloco"
          [neutral]="true"
          [dates]="o.lines.dates"
          [values]="o.lines.overpay"
          [reference]="o.lines.save"
          [referenceName]="'loans.puttingAside' | transloco"
          [format]="plain"
          [height]="240"
        />
        <ui-legend [items]="gainLegend" />
        <p class="meta">{{ o.after10 }}</p>
      </section>
    }

    <section>
      <h3>{{ 'loans.cushion' | transloco }}</h3>
      <p>{{ cushion() }}</p>
      <div class="controls">
        <ui-field [label]="'loans.monthlySpending' | transloco" [suffix]="'common.currency' | transloco">
          <input
            uiInput
            uiNumber
            name="spending"
            min="0"
            step="1"
            inputmode="decimal"
            [(ngModel)]="spending"
          />
        </ui-field>
        <ui-field [label]="'loans.setAside' | transloco" [suffix]="'common.currency' | transloco">
          <input uiInput uiNumber name="savings" min="0" step="1" inputmode="decimal" [(ngModel)]="savings" />
        </ui-field>
      </div>
    </section>

    <ui-details [label]="'common.howWeCount' | transloco">
      <p>{{ 'loans.overpayAssumptions' | transloco }}</p>
      <p>{{ 'loans.savingAssumptions' | transloco }}</p>
      <p>{{ 'loans.rateAssumptions' | transloco }}</p>
    </ui-details>
    <p class="meta">{{ 'loans.notAdvice' | transloco }}</p>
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
    .controls > ui-field {
      flex: 1 1 220px;
      max-width: 300px;
    }
    .verdict {
      margin: 0;
      padding: 14px 16px;
      border-radius: var(--radius);
      background: var(--accent-soft);
    }
    .amount {
      flex: 1 1 220px;
      max-width: 300px;
    }
    .amount input[type='range'] {
      width: 100%;
      height: 28px;
      margin: 4px 0 0;
      accent-color: var(--accent);
    }
    section {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    section p,
    h3 {
      margin: 0;
    }
    h3 {
      font-size: var(--type-base);
    }
    @media (max-width: 760px) {
      .controls ui-field,
      .amount {
        max-width: none;
      }
    }
  `,
})
export class OverpaymentCalculator {
  protected readonly form = new FormState();
  readonly loanId = input.required<number>();
  readonly today = input.required<string>();
  /** Rate of the next installment. */
  readonly rate = input.required<number>();
  readonly balance = input.required<number>();
  readonly payment = input.required<number>();
  readonly feePercent = input<number | null>(null);
  readonly feeUntil = input<string | null>(null);

  protected readonly errorText = errorText;
  protected readonly often = [
    { value: false, label: tr('loans.optionOnce') },
    { value: true, label: tr('loans.optionMonthly') },
  ];
  protected readonly effects = EFFECTS;
  protected readonly amount = signal<number | null>(500);
  protected readonly monthly = signal(true);
  protected readonly effect = signal<Effect>('shorter');
  protected readonly when = signal<'now' | 'after'>('now');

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
  protected readonly rates = get<SavingRates>(() => ({ url: 'loans/saving-rates' }));
  private readonly known = computed(() => (this.rates.hasValue() ? this.rates.value() : null));
  protected readonly deposit = linkedSignal(() => this.known()?.deposit?.rate ?? null);
  protected readonly bond = linkedSignal(() => this.known()?.bond?.rate ?? null);
  protected readonly spending = linkedSignal(() => this.known()?.monthlySpending ?? null);
  protected readonly savings = linkedSignal(() => this.known()?.savings ?? null);
  protected readonly ways = [
    { value: 'deposit' as const, label: tr('loans.deposit') },
    { value: 'bond' as const, label: tr('loans.bonds') },
  ];
  protected readonly way = signal<'deposit' | 'bond'>('bond');
  protected readonly plain = (x: number) => money(x, { digits: 0 });
  protected readonly percentText = percentText;
  protected readonly needed = computed(() => percentText(beforeTax(this.rate())));
  protected readonly gainLegend: LegendItem[] = [
    { kind: 'line', label: tr('loans.overpaying') },
    { kind: 'dash', label: tr('loans.puttingAside') },
  ];
  /** Where the slider ends: twice the installment, or the whole debt at once. */
  protected readonly top = computed(() =>
    this.monthly()
      ? Math.max(3000, Math.ceil(this.payment() / 500) * 1000)
      : Math.ceil(this.balance() / 500) * 500,
  );

  /** The rate of each way as a bar: after tax, with a mark where it stands before tax. */
  protected readonly bars = computed<CompareRow[]>(() => [
    { name: tr('loans.overpaymentNoTax'), value: this.rate(), previous: null },
    ...this.ways.flatMap((w) => {
      const rate = this.rateOf(w.value);
      return rate === null
        ? []
        : [{ name: tr('loans.afterTaxName', { name: w.label }), value: afterTax(rate), previous: rate }];
    }),
  ]);

  protected readonly verdict = computed(() => {
    const best = this.ways
      .map((w) => ({ name: w.label, rate: this.rateOf(w.value) }))
      .filter((w): w is { name: string; rate: number } => w.rate !== null)
      .sort((a, b) => b.rate - a.rate)[0];
    if (!best) return null;
    const args = {
      loan: percentText(this.rate()),
      name: best.name.toLowerCase(),
      other: percentText(afterTax(best.rate)),
    };
    const gap = rateGap(this.rate(), afterTax(best.rate));
    const [need, have] = [this.spending(), this.savings()];
    const short = need && have !== null && have < need * 3;
    const head = short
      ? gap > 0
        ? tr('loans.firstCushionThenOverpay')
        : tr('loans.firstCushion')
      : gap > 0
        ? tr('loans.betterOverpay')
        : gap < 0
          ? tr('loans.betterSave')
          : tr('loans.sameEither');
    return { head, why: tr('loans.verdictWhy', args) };
  });

  protected readonly cushion = computed(() => {
    const [need, have] = [this.spending(), this.savings()];
    if (!need) return tr('loans.cushionAsk');
    const range = { from: this.plain(need * 3), to: this.plain(need * 6) };
    if (have === null) return tr('loans.cushionSize', range);
    return have < need * 3
      ? tr('loans.cushionShort', { ...range, missing: this.plain(need * 3 - have) })
      : tr('loans.cushionEnough', range);
  });

  private rateOf(way: 'deposit' | 'bond') {
    return way === 'deposit' ? this.deposit() : this.bond();
  }

  /** `Po 10 latach nadpłata daje 12 000 zł, a odkładanie 9 000 zł`, or at the end of a shorter loan. */
  private sameMoneyText(l: Lines) {
    const i = Math.min(120, l.dates.length - 1);
    if (i < 0) return '';
    return tr('loans.sameMoneyAt', {
      when: month(l.dates[i]!),
      overpay: this.plain(l.overpay[i]!),
      save: this.plain(l.save[i]!),
    });
  }

  /** Where a rate comes from and for when, or that the person typed it. */
  protected source(way: 'deposit' | 'bond') {
    const r = this.known()?.[way];
    if (!r) return tr('loans.rateUnknown');
    if (this.rateOf(way) !== r.rate) return tr('loans.rateYours');
    const from = tr(way === 'deposit' ? 'loans.depositSource' : 'loans.bondSource', {
      month: month(`${r.month}-01`),
    });
    return r.old ? tr('loans.rateOld', { from }) : from;
  }

  protected setOften(monthly: boolean) {
    this.monthly.set(monthly);
    this.amount.set(monthly ? 500 : 10_000);
  }

  private readonly wanted = computed<Ask | null>(() => {
    const amount = this.amount();
    if (!amount) return null;
    const until = this.whens() && this.when() === 'after' ? this.feeUntil() : null;
    return {
      amount,
      monthly: this.monthly(),
      effect: this.effect(),
      from: until ? nextDay(until) : null,
      saving: this.rateOf(this.way()) ?? 0,
    };
  });
  /** What was asked last; follows the controls once they rest, so dragging the slider asks once. */
  private readonly ask = signal<Ask | null>(null);

  constructor() {
    effect((stop) => {
      const wanted = this.wanted();
      // The first question goes at once, with the rest of the screen.
      const timer = setTimeout(() => this.ask.set(wanted), untracked(this.ask) ? 250 : 0);
      stop(() => clearTimeout(timer));
    });
  }
  /** The lines come whenever `saving` is asked, which this screen always does. */
  protected readonly result = get<Simulation & { lines?: Lines }>(() => {
    const a = this.ask();
    return a ? { url: `loans/${this.loanId()}/simulate`, query: { ...a } } : undefined;
  });
  private readonly fresh = computed(() => {
    const a = this.ask();
    const r = this.result.hasValue() ? this.result.value() : undefined;
    if (!a || !r?.lines) return null;
    const lines = r.lines;
    return {
      ...r,
      ...a,
      lines,
      end: r.after.end ? month(r.after.end) : '–',
      fewer:
        r.fewerMonths > 0
          ? tr('loans.earlierBy', { count: plural(r.fewerMonths, 'loans.installmentsAccusative') })
          : tr('loans.noChange'),
      paid: r.after.overpayments - r.before.overpayments,
      debtLegend: [
        { kind: 'line', label: tr('loans.withOverpaymentsEnd', { end: endOf(r.after.end) }) },
        { kind: 'dash', label: tr('loans.withoutOverpaymentsEnd', { end: endOf(r.before.end) }) },
      ] satisfies LegendItem[],
      after10: this.sameMoneyText(lines),
    };
  });
  /** The last result stays while the next one is counted, so nothing below it jumps. */
  protected readonly outcome = linkedSignal<ReturnType<typeof this.fresh>, ReturnType<typeof this.fresh>>({
    source: this.fresh,
    computation: (now, before) =>
      now ?? (this.ask() && !this.result.error() ? (before?.value ?? null) : null),
  });
}

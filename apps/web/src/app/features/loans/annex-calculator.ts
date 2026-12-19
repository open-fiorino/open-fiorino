import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { errorText, get } from '../../core/api';
import {
  Button,
  Field,
  Form,
  FormState,
  money,
  MoneyPipe,
  Notice,
  plural,
  Segmented,
  Stat,
  UiInput,
  Stats,
} from '../../ui';
import type { AnnexResult } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

interface Ask {
  cost: number;
  rate: number;
  months: number;
}

/** What signing an annex with a new rate would give. Asks the server, saves nothing. */
@Component({
  selector: 'app-annex-calculator',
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
        <ui-field
          [label]="'loans.annexCost' | transloco"
          [suffix]="'common.currency' | transloco"
          [hint]="'loans.annexCostHint' | transloco"
        >
          <input
            uiInput
            type="number"
            name="cost"
            min="0"
            step="0.01"
            inputmode="decimal"
            required
            [(ngModel)]="cost"
          />
        </ui-field>
        <ui-field
          [label]="'loans.newFixedRate' | transloco"
          suffix="%"
          [hint]="'loans.newFixedRateHint' | transloco"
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
        <ui-segmented [label]="'loans.howLong' | transloco" [options]="periods" [(value)]="months" />
        <button uiButton="secondary">{{ 'loans.checkAnnex' | transloco }}</button>
      </div>
    </form>
    @if (result.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
    @if (outcome(); as o) {
      <ui-stats aria-live="polite">
        <ui-stat [label]="'loans.newInstallment' | transloco" [note]="o.diff">{{
          o.newPayment | money
        }}</ui-stat>
        <ui-stat [label]="'loans.costReturns' | transloco">{{ o.back }}</ui-stat>
        <ui-stat [label]="'loans.resultInAnnex' | transloco" [tone]="o.periodGain < 0 ? 'down' : 'up'">{{
          o.periodGain | money: 'sign'
        }}</ui-stat>
        <ui-stat [label]="'loans.resultOverall' | transloco" [tone]="o.wholeGain < 0 ? 'down' : 'up'">{{
          o.wholeGain | money: 'sign'
        }}</ui-stat>
      </ui-stats>
      <ui-notice [kind]="o.kind">{{ o.text }}</ui-notice>
    }
    <p class="meta">
      {{ 'loans.annexExplained' | transloco }}
    </p>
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
    @media (max-width: 760px) {
      .controls ui-field {
        max-width: none;
      }
    }
  `,
})
export class AnnexCalculator {
  protected readonly form = new FormState();
  readonly loanId = input.required<number>();

  protected readonly errorText = errorText;
  protected readonly periods = [
    { value: 36, label: tr('loans.years3') },
    { value: 60, label: tr('loans.years5') },
    { value: 84, label: tr('loans.years7') },
  ];
  protected readonly cost = signal<number | null>(null);
  protected readonly rate = signal<number | null>(null);
  protected readonly months = signal(60);

  private readonly ask = signal<Ask | null>(null);
  protected readonly result = get<AnnexResult>(() => {
    const a = this.ask();
    return a ? { url: `loans/${this.loanId()}/annex`, query: { ...a } } : undefined;
  });
  protected readonly outcome = computed(() => {
    const a = this.ask();
    if (!a || !this.result.hasValue()) return null;
    const r = this.result.value();
    if (!r) return null;
    const diff =
      r.monthly > 0
        ? tr('loans.lessMonthly', { monthly: money(r.monthly) })
        : r.monthly < 0
          ? tr('loans.moreMonthly', { monthly: money(-r.monthly) })
          : tr('loans.sameAsNow');
    const back =
      r.payback === null
        ? tr('loans.never')
        : tr('loans.afterInstallments', { count: plural(r.payback, 'loans.installmentsLocative') });
    const kind = r.verdict === 'pays' ? 'success' : r.verdict === 'long' ? 'warning' : 'error';
    const text =
      r.verdict === 'pays'
        ? tr('loans.annexPays', { back })
        : r.verdict === 'long'
          ? tr('loans.annexPaysLater', { wholeGain: money(r.wholeGain) })
          : r.wholeGain === 0
            ? tr('loans.annexNoChange')
            : tr('loans.annexLoses', { wholeGain: money(-r.wholeGain) });
    return { ...r, diff, back, kind: kind as 'success' | 'warning' | 'error', text };
  });

  protected count() {
    const [cost, rate] = [this.cost(), this.rate()];
    if (cost === null || rate === null) return;
    this.ask.set({ cost, rate, months: this.months() });
  }
}

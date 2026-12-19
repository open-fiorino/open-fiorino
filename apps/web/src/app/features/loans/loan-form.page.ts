import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api, errorText, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import {
  Actions,
  Button,
  Card,
  DayPipe,
  Field,
  Form,
  MoneyPipe,
  Notice,
  PageHeader,
  quantity,
  Segmented,
  Skeleton,
  Stat,
  UiInput,
} from '../../ui';
import {
  KINDS,
  type LoanChoices,
  type LoanDetails,
  type LoanKind,
  type Preview,
  RATE_TYPES,
  type RateType,
  span,
} from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Adds a loan, or changes a saved one without touching its overpayments and rate changes. */
@Component({
  selector: 'app-loan-form-page',
  imports: [
    TranslocoPipe,
    Actions,
    Button,
    Card,
    DayPipe,
    Field,
    Form,
    FormsModule,
    MoneyPipe,
    Notice,
    PageHeader,
    RouterLink,
    Segmented,
    Skeleton,
    Stat,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (!canWrite()) {
      <div class="stack">
        <ui-notice>{{ 'loans.viewerOnly' | transloco }}</ui-notice>
        <ui-actions>
          <a uiButton="secondary" [routerLink]="id() ? ['/loans', id()] : '/loans'">{{
            'loans.backToLoans' | transloco
          }}</a>
        </ui-actions>
      </div>
    } @else if (saved.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    } @else if (saved.hasValue() && saved.value()?.loan?.canChange === false) {
      <div class="stack">
        <ui-notice>{{ 'loans.notYours' | transloco }}</ui-notice>
        <ui-actions
          ><a uiButton="secondary" [routerLink]="['/loans', id()]">{{
            'loans.backToLoan' | transloco
          }}</a></ui-actions
        >
      </div>
    } @else if (id() && !filled()) {
      <ui-card><ui-skeleton [block]="260" /></ui-card>
    } @else {
      <form [uiForm]="form" (submitted)="save()">
        <ui-page-header
          [heading]="id() ? ('loans.editLoan' | transloco) : ('common.addLoan' | transloco)"
          [lead]="id() ? ('loans.editLead' | transloco) : ('loans.addLead' | transloco)"
        />
        <div class="layout">
          <div class="stack">
            <ui-card [heading]="'loans.contract' | transloco">
              <div class="form-grid">
                <ui-field [label]="'common.name' | transloco" [hint]="'loans.nameExample' | transloco">
                  <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
                </ui-field>
                <ui-field [label]="'loans.bank' | transloco"
                  ><input uiInput name="bank" maxlength="60" [(ngModel)]="bank"
                /></ui-field>
                <ui-field
                  [label]="'loans.loanAmount' | transloco"
                  [suffix]="'common.currency' | transloco"
                  [hint]="'loans.loanAmountHint' | transloco"
                >
                  <input
                    uiInput
                    type="number"
                    name="amount"
                    min="1"
                    step="0.01"
                    inputmode="decimal"
                    required
                    [(ngModel)]="amount"
                  />
                </ui-field>
                <ui-field [label]="'loans.firstDue' | transloco">
                  <input uiInput type="date" name="firstDue" required [(ngModel)]="firstDue" />
                </ui-field>
                <ui-field
                  [label]="'common.installmentCount' | transloco"
                  [suffix]="'loans.installmentsUnit' | transloco"
                  [hint]="years()"
                >
                  <input
                    uiInput
                    type="number"
                    name="months"
                    min="1"
                    max="600"
                    step="1"
                    inputmode="numeric"
                    required
                    [(ngModel)]="months"
                  />
                </ui-field>
              </div>
              <div class="stack choice">
                <ui-segmented
                  [label]="'loans.installmentKind' | transloco"
                  [options]="kinds"
                  [(value)]="kind"
                />
                <p class="meta">
                  @if (kind() === 'equal') {
                    {{ 'loans.equalText' | transloco }}
                  } @else {
                    {{ 'loans.decreasingText' | transloco }}
                  }
                </p>
              </div>
            </ui-card>

            <ui-card [heading]="'loans.rate' | transloco">
              <div class="stack choice">
                <ui-segmented
                  [label]="'loans.rateType' | transloco"
                  [options]="rateTypes"
                  [(value)]="rateType"
                />
                <p class="meta">
                  @switch (rateType()) {
                    @case ('fixed') {
                      {{ 'loans.fixedText' | transloco }}
                    }
                    @case ('periodic') {
                      {{ 'loans.periodicText' | transloco }}
                    }
                    @case ('variable') {
                      {{ 'loans.variableText' | transloco }}
                    }
                  }
                </p>
              </div>
              <div class="form-grid">
                @if (rateType() !== 'variable') {
                  <ui-field
                    [label]="
                      rateType() === 'fixed' ? ('loans.rate' | transloco) : ('loans.fixedRate' | transloco)
                    "
                    suffix="%"
                    [hint]="'loans.fixedRateHint' | transloco"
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
                @if (rateType() === 'periodic') {
                  <ui-field
                    [label]="'loans.fixedUntil' | transloco"
                    [hint]="'loans.fixedUntilHint' | transloco"
                  >
                    <input uiInput type="date" name="fixedUntil" required [(ngModel)]="fixedUntil" />
                  </ui-field>
                }
                @if (rateType() !== 'fixed') {
                  <ui-field [label]="'loans.index' | transloco" [hint]="'loans.indexExample' | transloco">
                    <input uiInput name="indexName" maxlength="30" [(ngModel)]="indexName" />
                  </ui-field>
                  <ui-field
                    [label]="'loans.indexRate' | transloco"
                    suffix="%"
                    [hint]="'loans.indexRateHint' | transloco"
                  >
                    <input
                      uiInput
                      type="number"
                      name="indexRate"
                      min="-10"
                      max="100"
                      step="0.01"
                      inputmode="decimal"
                      required
                      [(ngModel)]="indexRate"
                    />
                  </ui-field>
                  <ui-field
                    [label]="'loans.margin' | transloco"
                    suffix="%"
                    [hint]="'loans.marginHint' | transloco"
                  >
                    <input
                      uiInput
                      type="number"
                      name="margin"
                      min="0"
                      max="100"
                      step="0.01"
                      inputmode="decimal"
                      required
                      [(ngModel)]="margin"
                    />
                  </ui-field>
                }
              </div>
              @if (forecast(); as f) {
                <p class="meta">{{ f }}</p>
              }
            </ui-card>

            <ui-card [heading]="'loans.moreOptions' | transloco">
              <div class="form-grid">
                <ui-field
                  [label]="'loans.grace' | transloco"
                  [suffix]="'loans.monthsShort' | transloco"
                  [hint]="'loans.graceHint' | transloco"
                >
                  <input
                    uiInput
                    type="number"
                    name="grace"
                    min="0"
                    max="599"
                    step="1"
                    inputmode="numeric"
                    [(ngModel)]="grace"
                  />
                </ui-field>
                <ui-field
                  [label]="'loans.overpaymentFee' | transloco"
                  suffix="%"
                  [hint]="'loans.overpaymentFeeHint' | transloco"
                >
                  <input
                    uiInput
                    type="number"
                    name="feePercent"
                    min="0"
                    max="10"
                    step="0.01"
                    inputmode="decimal"
                    [(ngModel)]="feePercent"
                  />
                </ui-field>
                @if (feePercent()) {
                  <ui-field [label]="'loans.feeUntil' | transloco" [hint]="'loans.feeUntilHint' | transloco">
                    <input uiInput type="date" name="feeUntil" [(ngModel)]="feeUntil" />
                  </ui-field>
                }
                <ui-field
                  [label]="'loans.homeValue' | transloco"
                  [suffix]="'common.currency' | transloco"
                  [hint]="'loans.homeValueHint' | transloco"
                >
                  <input
                    uiInput
                    type="number"
                    name="homeValue"
                    min="1"
                    step="1"
                    inputmode="decimal"
                    [(ngModel)]="homeValue"
                  />
                </ui-field>
              </div>
            </ui-card>
            <ui-card [heading]="'loans.repayment' | transloco" [lead]="'loans.repaymentLead' | transloco">
              <div class="form-grid">
                <ui-field [label]="'loans.whoPays' | transloco">
                  <select uiInput name="payer" [(ngModel)]="payer">
                    <option [ngValue]="null">{{ 'loans.notGiven' | transloco }}</option>
                    @for (p of choices.value()?.people ?? []; track p.id) {
                      <option [ngValue]="p.id">{{ p.name }}</option>
                    }
                    <option ngValue="joint">{{ 'loans.together' | transloco }}</option>
                  </select>
                </ui-field>
                <ui-field [label]="'loans.payingAccount' | transloco">
                  <select uiInput name="accountId" [(ngModel)]="accountId">
                    <option [ngValue]="null">{{ 'loans.notGiven' | transloco }}</option>
                    @for (a of accounts(); track a.id) {
                      <option [ngValue]="a.id">{{ a.name }}</option>
                    }
                  </select>
                </ui-field>
                <ui-field
                  [label]="'loans.payingDay' | transloco"
                  [suffix]="'loans.dayUnit' | transloco"
                  [hint]="'loans.payingDayHint' | transloco"
                >
                  <input
                    uiInput
                    type="number"
                    name="dueDay"
                    min="1"
                    max="31"
                    step="1"
                    inputmode="numeric"
                    [(ngModel)]="dueDay"
                  />
                </ui-field>
                <ui-field
                  [label]="'loans.installmentEnvelope' | transloco"
                  [hint]="'loans.installmentEnvelopeHint' | transloco"
                >
                  <select uiInput name="envelopeId" [(ngModel)]="envelopeId">
                    <option [ngValue]="null">{{ 'loans.withoutEnvelope' | transloco }}</option>
                    @for (e of choices.value()?.envelopes ?? []; track e.id) {
                      <option [ngValue]="e.id">{{ e.name }}</option>
                    }
                  </select>
                </ui-field>
              </div>
            </ui-card>
          </div>

          <ui-card
            [heading]="'common.preview' | transloco"
            class="preview"
            [lead]="id() ? ('loans.withSavedChanges' | transloco) : ''"
          >
            <div aria-live="polite" class="stack">
              @if (preview.error(); as e) {
                <p class="meta">{{ errorText(e) }}</p>
              } @else if (shown(); as p) {
                <ui-stat
                  [label]="'loans.installment' | transloco"
                  [note]="p.dueDate ? ('loans.nearestOn' | transloco: { dueDate: (p.dueDate | day) }) : ''"
                  >{{ p.payment | money }}</ui-stat
                >
                @if (p.firstPayment !== p.payment) {
                  <ui-stat [label]="'loans.firstInstallment' | transloco">{{
                    p.firstPayment | money
                  }}</ui-stat>
                }
                <ui-stat
                  [label]="'loans.leftToday' | transloco"
                  [note]="'loans.leftCountOf' | transloco: { leftCount: p.leftCount, total: count(p) }"
                  >{{ p.balance | money }}</ui-stat
                >
                @if (p.end) {
                  <ui-stat [label]="'loans.payoffEnd' | transloco">{{ p.end | day }}</ui-stat>
                }
                <ui-stat
                  [label]="'loans.totalInterest' | transloco"
                  [note]="'loans.atAssumedRate' | transloco"
                  >{{ p.totalInterest | money }}</ui-stat
                >
              } @else {
                <p class="meta">{{ 'loans.fillIn' | transloco }}</p>
              }
            </div>
          </ui-card>
        </div>

        <ui-actions
          ><button uiButton [busy]="form.busy()">
            {{ id() ? ('loans.saveChanges' | transloco) : ('loans.saveLoan' | transloco) }}
          </button>
          <a uiButton="secondary" [routerLink]="id() ? ['/loans', id()] : '/loans'">{{
            'common.cancel' | transloco
          }}</a>
        </ui-actions>
      </form>
    }
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(220px, 1fr);
      align-items: start;
      gap: var(--gap);
    }
    .preview {
      position: sticky;
      top: var(--gap);
    }
    .choice {
      gap: 8px;
      margin-bottom: 16px;
    }
    @media (max-width: 760px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
      .preview {
        position: static;
      }
    }
  `,
})
export class LoanFormPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly form = new Submit();
  /** Set when editing a saved loan. */
  readonly id = input<string>();

  protected readonly errorText = errorText;
  protected readonly kinds = KINDS;
  protected readonly rateTypes = RATE_TYPES;
  protected readonly name = signal('');
  protected readonly bank = signal('');
  protected readonly amount = signal<number | null>(null);
  protected readonly firstDue = signal('');
  protected readonly months = signal<number | null>(null);
  protected readonly rate = signal<number | null>(null);
  protected readonly kind = signal<LoanKind>('equal');
  protected readonly rateType = signal<RateType>('fixed');
  protected readonly fixedUntil = signal('');
  protected readonly indexName = signal('');
  protected readonly indexRate = signal<number | null>(null);
  protected readonly margin = signal<number | null>(null);
  protected readonly grace = signal<number | null>(0);
  protected readonly feePercent = signal<number | null>(null);
  protected readonly feeUntil = signal('');
  protected readonly homeValue = signal<number | null>(null);
  protected readonly payer = signal<number | 'joint' | null>(null);
  protected readonly accountId = signal<number | null>(null);
  protected readonly dueDay = signal<number | null>(null);
  protected readonly envelopeId = signal<number | null>(null);
  protected readonly filled = signal(false);

  protected readonly choices = get<LoanChoices>(() =>
    this.canWrite() ? { url: 'loans/choices' } : undefined,
  );
  /** Accounts seen in full, plus the saved one when it is seen only by its balance. */
  protected readonly accounts = computed(() => {
    const list = this.choices.value()?.accounts ?? [];
    const l = this.saved.hasValue() ? this.saved.value()?.loan : undefined;
    return l?.accountId && l.accountName && !list.some((a) => a.id === l.accountId)
      ? [...list, { id: l.accountId, name: l.accountName }]
      : list;
  });

  protected readonly saved = get<LoanDetails>(() => (this.id() ? { url: `loans/${this.id()}` } : undefined));

  protected readonly years = computed(() => {
    const m = this.months();
    return m && m > 0 && Number.isInteger(m) ? span(m) : '';
  });
  protected readonly forecast = computed(() => {
    const [i, m] = [this.indexRate(), this.margin()];
    if (this.rateType() === 'fixed' || i === null || m === null) return '';
    const after = this.rateType() === 'periodic' ? tr('loans.afterFixed') : tr('loans.fromTomorrow');
    return tr('loans.forecastNote', {
      after,
      index: quantity(i),
      margin: quantity(m),
      rate: quantity(Math.round((i + m) * 100) / 100),
    });
  });

  /** The contract alone: the preview does not change with who repays or from where. */
  private readonly terms = computed(() => ({
    name: this.name(),
    bank: this.bank(),
    amount: this.amount(),
    firstDue: this.firstDue(),
    months: this.months(),
    rate: this.rateType() === 'variable' ? null : this.rate(),
    kind: this.kind(),
    rateType: this.rateType(),
    fixedUntil: this.rateType() === 'periodic' ? this.fixedUntil() || null : null,
    indexName: this.indexName(),
    indexRate: this.indexRate(),
    margin: this.margin(),
    grace: this.grace() ?? 0,
    feePercent: this.feePercent(),
    feeUntil: this.feePercent() ? this.feeUntil() || null : null,
    homeValue: this.homeValue(),
  }));

  private readonly body = computed(() => ({
    ...this.terms(),
    payer: this.payer(),
    accountId: this.accountId(),
    dueDay: this.dueDay(),
    envelopeId: this.envelopeId(),
  }));

  protected readonly preview = get<Preview>(() => {
    const b = this.terms();
    if (!b.amount || !b.months || !b.firstDue || (b.rate === null && b.rateType !== 'variable'))
      return undefined;
    const url = this.id() ? `loans/${this.id()}/preview` : 'loans/preview';
    return { url, query: { ...b, name: b.name || tr('common.preview') } };
  });

  protected readonly shown = computed(() => (this.preview.hasValue() ? this.preview.value() : undefined));

  constructor() {
    effect(() => {
      if (this.filled() || !this.saved.hasValue()) return;
      const l = this.saved.value()?.loan;
      if (!l) return;
      this.name.set(l.name);
      this.bank.set(l.bank);
      this.amount.set(l.amount);
      this.firstDue.set(l.firstDue);
      this.months.set(l.months);
      this.rate.set(l.rate);
      this.kind.set(l.kind);
      this.rateType.set(l.rateType);
      this.fixedUntil.set(l.fixedUntil ?? '');
      this.indexName.set(l.indexName);
      this.indexRate.set(l.indexRate);
      this.margin.set(l.margin);
      this.grace.set(l.grace);
      this.feePercent.set(l.feePercent);
      this.feeUntil.set(l.feeUntil ?? '');
      this.homeValue.set(l.homeValue);
      this.payer.set(l.payer);
      this.accountId.set(l.accountId);
      this.dueDay.set(l.dueDay);
      this.envelopeId.set(l.envelopeId);
      this.filled.set(true);
    });
  }

  protected count(p: Preview) {
    return p.paidCount + p.leftCount;
  }

  protected async save() {
    const id = this.id();
    await this.form.run(async () => {
      if (id) await this.api.put(`loans/${id}`, this.body());
      const target = id ?? (await this.api.post<{ id: number }>('loans', this.body())).id;
      await this.router.navigate(['/loans', target]);
    });
  }
}

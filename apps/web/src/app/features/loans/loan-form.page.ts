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

/** Adds a loan, or changes a saved one without touching its overpayments and rate changes. */
@Component({
  selector: 'app-loan-form-page',
  imports: [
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
        <ui-notice>Twoja rola w domu pozwala tylko oglądać, więc kredytu nie da się tu zapisać.</ui-notice>
        <ui-actions>
          <a uiButton="secondary" [routerLink]="id() ? ['/kredyty', id()] : '/kredyty'">Wróć do kredytów</a>
        </ui-actions>
      </div>
    } @else if (saved.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    } @else if (saved.hasValue() && saved.value()?.loan?.canChange === false) {
      <div class="stack">
        <ui-notice>Ten kredyt zmienia tylko osoba, która go dodała. Możesz go oglądać.</ui-notice>
        <ui-actions><a uiButton="secondary" [routerLink]="['/kredyty', id()]">Wróć do kredytu</a></ui-actions>
      </div>
    } @else if (id() && !filled()) {
      <ui-card><ui-skeleton [block]="260" /></ui-card>
    } @else {
      <form [uiForm]="form" (submitted)="save()">
        <ui-page-header
          [heading]="id() ? 'Edytuj kredyt' : 'Dodaj kredyt'"
          [lead]="
            id()
              ? 'Nadpłaty, zmiany oprocentowania i salda z banku zostają.'
              : 'Dane przepisz z umowy albo z harmonogramu z banku.'
          "
        />
        <div class="layout">
          <div class="stack">
            <ui-card heading="Umowa">
              <div class="form-grid">
                <ui-field label="Nazwa" hint="Na przykład: Mieszkanie">
                  <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
                </ui-field>
                <ui-field label="Bank"
                  ><input uiInput name="bank" maxlength="60" [(ngModel)]="bank"
                /></ui-field>
                <ui-field label="Kwota kredytu" suffix="zł" hint="Sama pożyczona kwota, bez odsetek">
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
                <ui-field label="Data pierwszej raty">
                  <input uiInput type="date" name="firstDue" required [(ngModel)]="firstDue" />
                </ui-field>
                <ui-field label="Liczba rat" suffix="rat" [hint]="years()">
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
                <ui-segmented label="Rodzaj rat" [options]="kinds" [(value)]="kind" />
                <p class="meta">
                  @if (kind() === 'equal') {
                    Raty równe: co miesiąc ta sama kwota, na początku głównie odsetki.
                  } @else {
                    Raty malejące: co miesiąc ta sama część długu, a rata spada razem z odsetkami.
                  }
                </p>
              </div>
            </ui-card>

            <ui-card heading="Oprocentowanie">
              <div class="stack choice">
                <ui-segmented label="Rodzaj oprocentowania" [options]="rateTypes" [(value)]="rateType" />
                <p class="meta">
                  @switch (rateType()) {
                    @case ('fixed') {
                      Jedna stopa przez cały kredyt. Zmianę zapiszesz później na stronie kredytu.
                    }
                    @case ('periodic') {
                      Stała stopa przez kilka lat, potem wskaźnik, na przykład WIBOR, plus marża banku.
                    }
                    @case ('variable') {
                      Wskaźnik, na przykład WIBOR, plus marża banku przez cały kredyt.
                    }
                  }
                </p>
              </div>
              <div class="form-grid">
                @if (rateType() !== 'variable') {
                  <ui-field
                    [label]="rateType() === 'fixed' ? 'Oprocentowanie' : 'Stała stopa'"
                    suffix="%"
                    hint="Roczne, razem z marżą banku"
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
                  <ui-field label="Stała do" hint="Ostatni dzień stałej stopy z umowy">
                    <input uiInput type="date" name="fixedUntil" required [(ngModel)]="fixedUntil" />
                  </ui-field>
                }
                @if (rateType() !== 'fixed') {
                  <ui-field label="Wskaźnik" hint="Na przykład: WIBOR 6M">
                    <input uiInput name="indexName" maxlength="30" [(ngModel)]="indexName" />
                  </ui-field>
                  <ui-field
                    label="Wartość wskaźnika w prognozie"
                    suffix="%"
                    hint="Dzisiejsza albo własne założenie"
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
                  <ui-field label="Marża banku" suffix="%" hint="Stała część z umowy">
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

            <ui-card heading="Karencja, nadpłaty i mieszkanie">
              <div class="form-grid">
                <ui-field
                  label="Karencja"
                  suffix="mies."
                  hint="Pierwsze raty tylko z odsetkami, wliczone w liczbę rat; 0, gdy jej nie ma"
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
                  label="Opłata za nadpłatę"
                  suffix="%"
                  hint="Część nadpłacanej kwoty; puste, gdy jej nie ma"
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
                  <ui-field label="Opłata do" hint="Puste: przez cały kredyt">
                    <input uiInput type="date" name="feeUntil" [(ngModel)]="feeUntil" />
                  </ui-field>
                }
                <ui-field
                  label="Wartość mieszkania"
                  suffix="zł"
                  hint="Opcjonalnie; nie wchodzi do oszczędności"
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
            <ui-card
              heading="Spłata"
              lead="Opcjonalnie. Z kontem Bilans rozpozna ratę na wyciągu i pokaże, czy zeszła."
            >
              <div class="form-grid">
                <ui-field label="Kto spłaca">
                  <select uiInput name="payer" [(ngModel)]="payer">
                    <option [ngValue]="null">Nie podano</option>
                    @for (p of choices.value()?.people ?? []; track p.id) {
                      <option [ngValue]="p.id">{{ p.name }}</option>
                    }
                    <option ngValue="joint">Wspólnie</option>
                  </select>
                </ui-field>
                <ui-field label="Konto, z którego schodzi rata">
                  <select uiInput name="accountId" [(ngModel)]="accountId">
                    <option [ngValue]="null">Nie podano</option>
                    @for (a of accounts(); track a.id) {
                      <option [ngValue]="a.id">{{ a.name }}</option>
                    }
                  </select>
                </ui-field>
                <ui-field label="Dzień pobrania raty" suffix="dnia" hint="Puste: dzień z daty pierwszej raty">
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
                <ui-field label="Koperta raty" hint="Zwykła koperta, z której idzie rata">
                  <select uiInput name="envelopeId" [(ngModel)]="envelopeId">
                    <option [ngValue]="null">Bez koperty</option>
                    @for (e of choices.value()?.envelopes ?? []; track e.id) {
                      <option [ngValue]="e.id">{{ e.name }}</option>
                    }
                  </select>
                </ui-field>
              </div>
            </ui-card>
          </div>

          <ui-card heading="Podgląd" class="preview" [lead]="id() ? 'Razem z zapisanymi zmianami' : ''">
            <div aria-live="polite" class="stack">
              @if (preview.error(); as e) {
                <p class="meta">{{ errorText(e) }}</p>
              } @else if (shown(); as p) {
                <ui-stat label="Rata" [note]="p.dueDate ? 'najbliższa, ' + (p.dueDate | day) : ''">{{
                  p.payment | money
                }}</ui-stat>
                @if (p.firstPayment !== p.payment) {
                  <ui-stat label="Pierwsza rata">{{ p.firstPayment | money }}</ui-stat>
                }
                <ui-stat label="Do spłaty dziś" [note]="'zostało ' + p.leftCount + ' z ' + count(p)">{{
                  p.balance | money
                }}</ui-stat>
                @if (p.end) {
                  <ui-stat label="Koniec spłaty">{{ p.end | day }}</ui-stat>
                }
                <ui-stat label="Odsetki razem" note="przy założonej stopie">{{
                  p.totalInterest | money
                }}</ui-stat>
              } @else {
                <p class="meta">Uzupełnij kwotę, datę pierwszej raty, liczbę rat i oprocentowanie.</p>
              }
            </div>
          </ui-card>
        </div>

        <ui-actions
          ><button uiButton [busy]="form.busy()">{{ id() ? 'Zapisz zmiany' : 'Zapisz kredyt' }}</button>
          <a uiButton="secondary" [routerLink]="id() ? ['/kredyty', id()] : '/kredyty'">Anuluj</a>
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
    const after = this.rateType() === 'periodic' ? 'Po okresie stałej stopy' : 'Od jutra';
    return `${after} prognoza liczy ${quantity(i)}% + ${quantity(m)}% = ${quantity(Math.round((i + m) * 100) / 100)}% rocznie. Założenie zmienisz tu w każdej chwili.`;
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
    return { url, query: { ...b, name: b.name || 'Podgląd' } };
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
      await this.router.navigate(['/kredyty', target]);
    });
  }
}

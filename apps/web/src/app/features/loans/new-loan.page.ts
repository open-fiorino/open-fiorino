import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Api, errorText } from '../../core/api';
import { Button, Card, Field, MoneyPipe, Notice, PageHeader, Segmented, Stat, UiInput } from '../../ui';
import { firstPayment, KINDS, type LoanKind, span } from './model';

@Component({
  selector: 'app-new-loan-page',
  imports: [
    Button,
    Card,
    Field,
    FormsModule,
    MoneyPipe,
    Notice,
    PageHeader,
    RouterLink,
    Segmented,
    Stat,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="stack" (ngSubmit)="save()">
      <ui-page-header heading="Dodaj kredyt" lead="Dane przepisz z umowy albo z harmonogramu z banku." />
      <div class="layout">
        <ui-card heading="Umowa">
          <div class="form-grid">
            <ui-field label="Nazwa" hint="Na przykład: Mieszkanie">
              <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
            </ui-field>
            <ui-field label="Bank"><input uiInput name="bank" maxlength="60" [(ngModel)]="bank" /></ui-field>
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
            <ui-field label="Oprocentowanie" suffix="%" hint="Roczne, razem z marżą banku">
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
          </div>
          <div class="stack kind">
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

        <ui-card heading="Podgląd" class="preview">
          @if (preview(); as p) {
            <ui-stat [label]="kind() === 'equal' ? 'Rata' : 'Pierwsza rata'">{{ p | money }}</ui-stat>
            <ui-stat label="Okres">{{ years() }}</ui-stat>
          } @else {
            <p class="meta">Uzupełnij kwotę, liczbę rat i oprocentowanie.</p>
          }
        </ui-card>
      </div>

      @if (error()) {
        <ui-notice kind="error">{{ error() }}</ui-notice>
      }
      <div class="row">
        <button uiButton [busy]="busy()" [disabled]="busy()">Zapisz kredyt</button>
        <a uiButton="secondary" routerLink="/kredyty">Anuluj</a>
      </div>
    </form>
  `,
  styles: `
    .layout {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(220px, 1fr);
      align-items: start;
      gap: var(--gap);
    }
    .kind {
      gap: 8px;
    }
    @media (max-width: 760px) {
      .layout {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class NewLoanPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);

  protected readonly kinds = KINDS;
  protected readonly name = signal('');
  protected readonly bank = signal('');
  protected readonly amount = signal<number | null>(null);
  protected readonly firstDue = signal('');
  protected readonly months = signal<number | null>(null);
  protected readonly rate = signal<number | null>(null);
  protected readonly kind = signal<LoanKind>('equal');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  protected readonly years = computed(() => {
    const m = this.months();
    return m && m > 0 && Number.isInteger(m) ? span(m) : '';
  });
  protected readonly preview = computed(() => {
    const [a, m, r] = [this.amount(), this.months(), this.rate()];
    if (!a || a <= 0 || !m || m < 1 || r === null || r < 0) return null;
    return firstPayment(a, m, r, this.kind());
  });

  protected async save() {
    this.busy.set(true);
    this.error.set('');
    try {
      const { id } = await this.api.post<{ id: number }>('loans', {
        name: this.name(),
        bank: this.bank(),
        amount: this.amount(),
        firstDue: this.firstDue(),
        months: this.months(),
        rate: this.rate(),
        kind: this.kind(),
      });
      await this.router.navigate(['/kredyty', id]);
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}

import { ChangeDetectionStrategy, Component, inject, model, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText } from '../../core/api';
import { Button, Field, Icon, Notice, UiInput } from '../../ui';
import { type BankRow, type Cost, type Payout, today } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

/** What a bank's list of operations says about a loan. */
export interface History {
  payouts: Payout[];
  costs: Cost[];
  installments: BankRow[];
}

/** Tranches paid out or planned, typed in or read from the bank's list of operations. */
@Component({
  selector: 'app-payouts-field',
  imports: [TranslocoPipe, Button, Field, FormsModule, Icon, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h3>{{ 'loans.payouts' | transloco }}</h3>
    <p class="meta">{{ 'loans.payoutsText' | transloco }}</p>
    @for (p of payouts(); track $index) {
      <div class="line" role="group" [attr.aria-label]="'loans.payoutNumber' | transloco: { n: $index + 1 }">
        <ui-field
          [label]="'loans.payoutDay' | transloco"
          [hint]="p.date > now ? ('loans.payoutPlanned' | transloco) : ''"
        >
          <input
            uiInput
            type="date"
            required
            [name]="'payoutDate' + $index"
            [ngModel]="p.date"
            (ngModelChange)="set($index, { date: $event })"
          />
        </ui-field>
        <ui-field [label]="'common.amount' | transloco" [suffix]="'common.currency' | transloco">
          <input
            uiInput
            type="number"
            min="0.01"
            step="0.01"
            inputmode="decimal"
            required
            [name]="'payoutAmount' + $index"
            [ngModel]="p.amount || null"
            (ngModelChange)="set($index, { amount: $event ?? 0 })"
          />
        </ui-field>
        <button
          uiButton="icon"
          type="button"
          [attr.aria-label]="'loans.removePayout' | transloco: { n: $index + 1 }"
          (click)="remove($index)"
        >
          <ui-icon name="trash" />
        </button>
      </div>
    }
    <div class="row">
      <button uiButton="secondary" type="button" (click)="add()">
        <ui-icon name="plus" />{{ 'loans.addPayout' | transloco }}
      </button>
      <button uiButton="secondary" type="button" [busy]="busy()" (click)="file.click()">
        <ui-icon name="import" />{{ 'loans.readHistory' | transloco }}
      </button>
      <input #file type="file" hidden accept=".csv" (change)="read(file.files); file.value = ''" />
    </div>
    @if (error()) {
      <ui-notice kind="error">{{ error() }}</ui-notice>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    h3,
    p {
      margin: 0;
    }
    h3 {
      font-size: var(--type-base);
    }
    .line {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
      align-items: start;
      gap: 12px;
    }
    @media (max-width: 760px) {
      .line {
        grid-template-columns: minmax(0, 1fr) auto;
        padding-bottom: 12px;
        border-bottom: 1px solid var(--line);
      }
      .line ui-field:first-child {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class PayoutsField {
  private readonly api = inject(Api);
  readonly payouts = model.required<Payout[]>();
  /** The rest of the file that was read. */
  readonly history = output<History>();
  protected readonly now = today();
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected set(i: number, change: Partial<Payout>) {
    this.payouts.update((list) => list.map((p, k) => (k === i ? { ...p, ...change } : p)));
  }
  protected add() {
    this.payouts.update((list) => [...list, { date: '', amount: 0 }]);
  }
  protected remove(i: number) {
    this.payouts.update((list) => list.filter((_, k) => k !== i));
  }

  protected async read(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const h = await this.api.upload<History>('loans/history', file);
      this.payouts.set(h.payouts);
      this.history.emit(h);
    } catch (e) {
      this.error.set(errorText(e));
    }
    this.busy.set(false);
  }
}

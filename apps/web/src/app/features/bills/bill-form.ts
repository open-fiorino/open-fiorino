import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, type Option, Segmented, UiInput } from '../../ui';
import { type BillKind, type Cycle, CYCLES } from './model';

const KINDS: Option<BillKind>[] = [
  { value: 'payment', label: 'Płatność' },
  { value: 'income', label: 'Wpływ' },
];

/** A regular payment or income added by hand. */
@Component({
  selector: 'app-bill-form',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Dodaj stały rachunek" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <ui-segmented label="Rodzaj" [options]="kinds" [(value)]="kind" />
        <div class="form-grid">
          <ui-field label="Nazwa">
            <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
          </ui-field>
          <ui-field label="Kwota" suffix="zł">
            <input
              uiInput
              name="amount"
              type="number"
              inputmode="decimal"
              min="0.01"
              step="0.01"
              required
              [(ngModel)]="amount"
            />
          </ui-field>
          <ui-field label="Jak często">
            <select uiInput name="cycle" [(ngModel)]="cycle">
              @for (c of cycles; track c.value) {
                <option [ngValue]="c.value">{{ c.label }}</option>
              }
            </select>
          </ui-field>
          <ui-field label="Następna płatność">
            <input uiInput type="date" name="anchor" required [(ngModel)]="anchor" />
          </ui-field>
          <ui-field label="Konto">
            <select uiInput name="accountId" [(ngModel)]="accountId">
              <option [ngValue]="null">Bez konta</option>
              @for (a of accounts(); track a.id) {
                <option [ngValue]="a.id">{{ a.name }}</option>
              }
            </select>
          </ui-field>
          <ui-field label="Kategoria" hint="Wskazuje kopertę, z której płatność zejdzie.">
            <select uiInput name="categoryId" [(ngModel)]="categoryId">
              <option [ngValue]="null">Bez kategorii</option>
              @for (c of categories(); track c.id) {
                <option [ngValue]="c.id">{{ c.name }}</option>
              }
            </select>
          </ui-field>
        </div>
        <ui-field
          label="Słowa z opisu na wyciągu"
          hint="Po nich rozpoznamy płatność na wyciągu. Puste pole: nazwa."
        >
          <input uiInput name="pattern" maxlength="60" [(ngModel)]="pattern" />
        </ui-field>
        <ui-actions><button uiButton [busy]="form.busy()">Dodaj</button></ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class BillForm {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly accounts = input<{ id: number; name: string }[]>([]);
  readonly categories = input<{ id: number; name: string }[]>([]);
  readonly saved = output<string>();

  protected readonly kinds = KINDS;
  protected readonly cycles = CYCLES;
  protected readonly kind = signal<BillKind>('payment');
  protected readonly name = signal('');
  protected readonly amount = signal<number | null>(null);
  protected readonly cycle = signal<Cycle>('monthly');
  protected readonly anchor = signal('');
  protected readonly accountId = signal<number | null>(null);
  protected readonly categoryId = signal<number | null>(null);
  protected readonly pattern = signal('');

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.kind.set('payment');
        this.name.set('');
        this.amount.set(null);
        this.cycle.set('monthly');
        this.anchor.set('');
        this.accountId.set(null);
        this.categoryId.set(null);
        this.pattern.set('');
        this.form.reset();
      });
    });
  }

  protected async save() {
    const body = {
      kind: this.kind(),
      name: this.name(),
      amount: Number(this.amount()),
      cycle: this.cycle(),
      anchor: this.anchor(),
      accountId: this.accountId(),
      categoryId: this.categoryId(),
      pattern: this.pattern(),
    };
    if (!(await this.form.run(() => this.api.post('bills', body)))) return;
    this.open.set(false);
    this.saved.emit(`${body.name.trim()} jest na liście stałych płatności.`);
  }
}

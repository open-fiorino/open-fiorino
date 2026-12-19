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
import { Actions, Button, Dialog, Field, Form, money, type Option, Segmented, UiInput } from '../../ui';
import type { Jar } from './model';

/** Puts money into a piggy bank or takes it out. The money itself stays on the accounts. */
@Component({
  selector: 'app-jar-deposit',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, Segmented, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'Skarbonka ' + (jar()?.name ?? '')" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <ui-segmented label="Co robisz" [options]="kinds" [(value)]="kind" />
        <div class="form-grid">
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
          <ui-field label="Dzień">
            <input uiInput name="date" type="date" required [(ngModel)]="date" />
          </ui-field>
        </div>
        <p class="meta">
          Skarbonka to licznik. Przelew na konto oszczędnościowe zrób w banku; tu zapisz, ile odłożone.
        </p>
        <ui-actions>
          <button uiButton [busy]="form.busy()">{{ kind() === 'in' ? 'Odłóż' : 'Wyjmij' }}</button>
        </ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class JarDeposit {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly jar = input<Jar | null>(null);
  readonly day = input.required<string>();
  readonly saved = output<string>();

  protected readonly kinds: Option<string>[] = [
    { value: 'in', label: 'Odkładam' },
    { value: 'out', label: 'Wyjmuję' },
  ];
  protected readonly kind = signal('in');
  protected readonly amount = signal<number | null>(null);
  protected readonly date = signal('');

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.kind.set('in');
        this.amount.set(this.jar()?.monthly ?? null);
        this.date.set(this.day());
        this.form.reset();
      });
    });
  }

  protected async save() {
    const j = this.jar();
    if (!j) return;
    const value = Number(this.amount());
    const amount = this.kind() === 'in' ? value : -value;
    const ok = await this.form.run(() =>
      this.api.post(`savings/jars/${j.id}/deposits`, { amount, date: this.date() }),
    );
    if (!ok) return;
    this.open.set(false);
    this.saved.emit(
      amount > 0
        ? `Odłożone ${money(value)} do skarbonki ${j.name}.`
        : `Wyjęte ${money(value)} ze skarbonki ${j.name}.`,
    );
  }
}

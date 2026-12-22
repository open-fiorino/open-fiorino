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
import {
  Actions,
  Button,
  Dialog,
  Field,
  Form,
  money,
  type Option,
  Segmented,
  UiInput,
  UiNumber,
} from '../../ui';
import type { Jar } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Puts money into a piggy bank or takes it out. The money itself stays on the accounts. */
@Component({
  selector: 'app-jar-deposit',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, Segmented, UiInput, UiNumber],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'savings.jarNamed' | transloco: { name: jar()?.name ?? '' }" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <ui-segmented [label]="'savings.whatYouDo' | transloco" [options]="kinds" [(value)]="kind" />
        <div class="form-grid">
          <ui-field [label]="'common.amount' | transloco" [suffix]="'common.currency' | transloco">
            <input
              uiInput
              name="amount"
              uiNumber
              inputmode="decimal"
              min="0.01"
              step="0.01"
              required
              [(ngModel)]="amount"
            />
          </ui-field>
          <ui-field [label]="'common.day' | transloco">
            <input uiInput name="date" type="date" required [(ngModel)]="date" />
          </ui-field>
        </div>
        <p class="meta">
          {{ 'savings.depositNote' | transloco }}
        </p>
        <ui-actions>
          <button uiButton [busy]="form.busy()">
            {{ kind() === 'in' ? ('savings.putIn' | transloco) : ('savings.takeOut' | transloco) }}
          </button>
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
    { value: 'in', label: tr('savings.puttingIn') },
    { value: 'out', label: tr('savings.takingOut') },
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
        ? tr('savings.depositDone', { value: money(value), name: j.name })
        : tr('savings.withdrawalDone', { value: money(value), name: j.name }),
    );
  }
}

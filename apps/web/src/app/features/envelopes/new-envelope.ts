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
import { TranslocoPipe } from '@jsverse/transloco';
import { Api } from '../../core/api';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, type IconName, UiInput } from '../../ui';
import { IconMark } from './icon-mark';

type Kind = 'spending' | 'payment' | 'jar';
const KINDS: { value: Kind; name: string; text: string; icon: IconName; color: number | string }[] = [
  {
    value: 'spending',
    icon: 'shopping',
    color: 1,
    name: tr('envelopes.kindSpending'),
    text: tr('envelopes.kindSpendingText'),
  },
  {
    value: 'payment',
    icon: 'payments',
    color: 0,
    name: tr('envelopes.kindPayment'),
    text: tr('envelopes.kindPaymentText'),
  },
  {
    value: 'jar',
    icon: 'jar',
    color: 'var(--jar)',
    name: tr('envelopes.kindJar'),
    text: tr('envelopes.kindJarText'),
  },
];

/** "Nowa koperta": first what kind it is. A payment goes on to its own form. */
@Component({
  selector: 'app-new-envelope',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, IconMark, TranslocoPipe, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'envelopes.new' | transloco" [(open)]="open">
      <div class="kinds" role="group" [attr.aria-label]="'envelopes.kind' | transloco">
        @for (k of kinds; track k.value) {
          <button type="button" [attr.aria-pressed]="kind() === k.value" (click)="pick(k.value)">
            <app-icon-mark [icon]="k.icon" [color]="k.color" />
            <span
              ><strong>{{ k.name }}</strong
              ><span class="meta">{{ k.text }}</span></span
            >
          </button>
        }
      </div>
      <form [uiForm]="form" (submitted)="save()">
        <div class="form-grid">
          <ui-field [label]="'common.name' | transloco"
            ><input uiInput name="name" required maxlength="40" [(ngModel)]="name"
          /></ui-field>
          <ui-field [label]="'envelopes.monthlyAmount' | transloco" [suffix]="'common.currency' | transloco">
            <input
              uiInput
              name="amount"
              type="number"
              inputmode="decimal"
              min="0"
              step="0.01"
              [(ngModel)]="amount"
            />
          </ui-field>
        </div>
        <ui-actions
          ><button uiButton [busy]="form.busy()">{{ 'common.add' | transloco }}</button></ui-actions
        >
      </form>
    </ui-dialog>
  `,
  styles: `
    .kinds {
      display: grid;
      gap: 8px;
    }
    .kinds button {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--card);
      text-align: left;
    }
    .kinds button:hover {
      border-color: var(--control);
    }
    .kinds button[aria-pressed='true'] {
      border-color: var(--action);
      box-shadow: inset 0 0 0 1px var(--action);
    }
    .kinds span {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
  `,
})
export class NewEnvelope {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly month = input.required<string>();
  readonly saved = output<string>();
  /** A regular payment has a day and an account too, so its own form asks for them. */
  readonly payment = output<void>();

  protected readonly kinds = KINDS;
  protected readonly kind = signal<Kind>('spending');
  protected readonly name = signal('');
  protected readonly amount = signal<number | null>(null);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.kind.set('spending');
        this.name.set('');
        this.amount.set(null);
        this.form.reset();
      });
    });
  }

  protected pick(kind: Kind) {
    if (kind === 'payment') {
      this.open.set(false);
      this.payment.emit();
    } else this.kind.set(kind);
  }

  protected async save() {
    const [name, amount] = [this.name(), Number(this.amount() ?? 0)];
    const ok = await this.form.run(() =>
      this.kind() === 'jar'
        ? this.api.post('savings/jars', { name, monthly: amount, day: `${this.month()}-01` })
        : this.api.post('envelopes', { month: this.month(), name, amount }),
    );
    if (!ok) return;
    this.open.set(false);
    this.saved.emit(tr('envelopes.added', { name: name.trim() }));
  }
}

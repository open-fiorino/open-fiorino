import {
  ChangeDetectionStrategy,
  Component,
  computed,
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
import { Api, get } from '../../core/api';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, Icon, type IconName, UiInput, UiNumber } from '../../ui';
import { IconMark } from './icon-mark';
import { proposedKinds, type ShopKind } from './model';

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
  imports: [
    Actions,
    Button,
    Dialog,
    Field,
    Form,
    FormsModule,
    Icon,
    IconMark,
    TranslocoPipe,
    UiInput,
    UiNumber,
  ],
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
              uiNumber
              inputmode="decimal"
              min="0"
              step="0.01"
              [(ngModel)]="amount"
            />
          </ui-field>
        </div>
        @if (kind() === 'spending' && proposed().length) {
          <p class="meta">{{ 'envelopes.fitsNew' | transloco }}</p>
          <div class="fits" role="group" [attr.aria-label]="'envelopes.shopKinds' | transloco">
            @for (k of proposed(); track k.kind) {
              <button type="button" [attr.aria-pressed]="picked().includes(k.kind)" (click)="toggle(k)">
                <ui-icon [name]="picked().includes(k.kind) ? 'check' : 'plus'" [size]="16" />{{ k.name }}
              </button>
            }
          </div>
        }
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
    .fits {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .fits button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 44px;
      padding: 0 14px;
      border: 1px dashed var(--control);
      border-radius: var(--round);
      background: var(--card);
      font-weight: 500;
    }
    .fits button:hover {
      background: var(--sunk);
    }
    .fits button[aria-pressed='true'] {
      border-style: solid;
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
  private readonly shops = get<ShopKind[]>(() => (this.open() ? { url: 'envelopes/kinds' } : undefined));
  /** Kinds of shops that fit the name; nothing goes there without a click. */
  protected readonly proposed = computed(() => proposedKinds(this.name(), this.shops.value() ?? []));
  protected readonly picked = signal<string[]>([]);
  protected toggle({ kind }: ShopKind) {
    this.picked.update((all) => (all.includes(kind) ? all.filter((k) => k !== kind) : [...all, kind]));
  }

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.kind.set('spending');
        this.name.set('');
        this.amount.set(null);
        this.picked.set([]);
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
    const ok = await this.form.run(async () => {
      if (this.kind() === 'jar')
        return this.api.post('savings/jars', { name, monthly: amount, day: `${this.month()}-01` });
      const { id } = await this.api.post<{ id: number }>('envelopes', { month: this.month(), name, amount });
      for (const k of this.proposed().filter((x) => this.picked().includes(x.kind)))
        await this.api.post('envelopes/kinds', { kind: k.kind, to: id });
      return id;
    });
    if (!ok) return;
    this.open.set(false);
    this.saved.emit(tr('envelopes.added', { name: name.trim() }));
  }
}

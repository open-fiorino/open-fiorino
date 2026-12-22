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
import {
  Actions,
  Button,
  Dialog,
  Field,
  Form,
  inMonthNamed,
  money,
  type Option,
  Segmented,
  UiInput,
  UiNumber,
} from '../../ui';
import { type BillKind, type Cycle, CYCLES, type Overview } from './model';

const KINDS: Option<BillKind>[] = [
  { value: 'payment', label: tr('bills.payment') },
  { value: 'income', label: tr('bills.income') },
];
const AMOUNTS: Option<string>[] = [
  { value: 'same', label: tr('bills.alwaysSame') },
  { value: 'varies', label: tr('bills.varies') },
];

/** A regular payment or income: a new one, or a change of the one with `billId`. */
@Component({
  selector: 'app-bill-form',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, Segmented, UiInput, UiNumber],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="bill()?.name ?? (billId() ? '' : ('bills.addBill' | transloco))" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        @if (!billId()) {
          <ui-segmented [label]="'common.kind' | transloco" [options]="kinds" [(value)]="kind" />
        }
        <ui-field [label]="'common.name' | transloco">
          <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
        </ui-field>
        @if (kind() === 'payment') {
          <ui-segmented
            [label]="'bills.amountKind' | transloco"
            [options]="amounts"
            [value]="varies() ? 'varies' : 'same'"
            (valueChange)="varies.set($event === 'varies')"
          />
        }
        <div class="form-grid">
          <ui-field
            [label]="varies() ? ('bills.moreOrLess' | transloco) : ('common.amount' | transloco)"
            [suffix]="'common.currency' | transloco"
            [hint]="averageHint()"
          >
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
          <ui-field [label]="'bills.howOften' | transloco">
            <select uiInput name="cycle" [(ngModel)]="cycle">
              @for (c of cycles; track c.value) {
                <option [ngValue]="c.value">{{ c.label }}</option>
              }
            </select>
          </ui-field>
          <ui-field [label]="'bills.nextPayment' | transloco">
            <input uiInput type="date" name="anchor" required [(ngModel)]="anchor" />
          </ui-field>
          @if (!billId()) {
            <ui-field [label]="'common.account' | transloco">
              <select uiInput name="accountId" [(ngModel)]="accountId">
                <option [ngValue]="null">{{ 'bills.withoutAccount' | transloco }}</option>
                @for (a of accounts(); track a.id) {
                  <option [ngValue]="a.id">{{ a.name }}</option>
                }
              </select>
            </ui-field>
          }
          @if (billId() && varies() && waiting()) {
            <ui-field
              [label]="'bills.realAmount' | transloco: { month: inMonth() }"
              [suffix]="'common.currency' | transloco"
              [example]="'bills.realAmountHint' | transloco"
            >
              <input
                uiInput
                name="actual"
                uiNumber
                inputmode="decimal"
                min="0.01"
                step="0.01"
                [(ngModel)]="actual"
              />
            </ui-field>
          }
        </div>
        @if (varies()) {
          <p class="meta">{{ 'bills.variesNote' | transloco }}</p>
        }
        @if (!billId()) {
          <ui-field [label]="'bills.pattern' | transloco" [hint]="'bills.patternHint' | transloco">
            <input uiInput name="pattern" maxlength="60" [(ngModel)]="pattern" />
          </ui-field>
        }
        <ui-actions>
          <button uiButton [busy]="form.busy()">
            {{ billId() ? ('common.save' | transloco) : ('bills.add' | transloco) }}
          </button>
          @if (confirming()) {
            <button uiButton="danger" type="button" (click)="remove()">
              {{ 'common.confirmRemove' | transloco }}
            </button>
          } @else if (billId()) {
            <button uiButton="link" type="button" (click)="confirming.set(true)">
              {{ 'bills.removeFromList' | transloco }}
            </button>
          }
        </ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class BillForm {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly accounts = input<{ id: number; name: string }[]>([]);
  /** The payment to change; none for a new one. */
  readonly billId = input<number | null>(null);
  /** The month its real amount may be typed for, while it waits for a charge. */
  readonly month = input('');
  readonly waiting = input(false);
  readonly saved = output<string>();

  protected readonly kinds = KINDS;
  protected readonly amounts = AMOUNTS;
  protected readonly cycles = CYCLES;
  protected readonly kind = signal<BillKind>('payment');
  protected readonly name = signal('');
  protected readonly amount = signal<number | null>(null);
  protected readonly varies = signal(false);
  protected readonly actual = signal<number | null>(null);
  protected readonly cycle = signal<Cycle>('monthly');
  protected readonly anchor = signal('');
  protected readonly accountId = signal<number | null>(null);
  protected readonly pattern = signal('');
  protected readonly confirming = signal(false);

  private readonly all = get<Overview>(() => (this.open() && this.billId() ? { url: 'bills' } : undefined));
  protected readonly bill = computed(
    () => this.all.value()?.bills.find((b) => b.id === this.billId()) ?? null,
  );
  protected readonly inMonth = computed(() =>
    this.month() ? inMonthNamed(Number(this.month().slice(5)) - 1) : '',
  );
  protected readonly averageHint = computed(() => {
    const average = this.bill()?.average;
    return this.varies() && average ? tr('bills.averageOfThree', { amount: money(average) }) : '';
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const b = this.bill();
      untracked(() => {
        this.kind.set(b?.kind ?? 'payment');
        this.name.set(b?.name ?? '');
        this.amount.set(b?.set ?? null);
        this.varies.set(b?.varies ?? false);
        this.cycle.set(b?.cycle ?? 'monthly');
        this.anchor.set(b?.next ?? '');
        this.actual.set(null);
        this.accountId.set(null);
        this.pattern.set('');
        this.confirming.set(false);
        this.form.reset();
      });
    });
  }

  protected async save() {
    const id = this.billId();
    const name = this.name();
    const body = {
      name,
      amount: Number(this.amount()),
      cycle: this.cycle(),
      varies: this.kind() === 'payment' && this.varies(),
      // An unchanged day keeps the one its charges were matched by.
      ...(this.anchor() === this.bill()?.next ? {} : { anchor: this.anchor() }),
    };
    const ok = await this.form.run(async () => {
      if (!id) {
        const rest = { kind: this.kind(), accountId: this.accountId(), pattern: this.pattern() };
        await this.api.post('bills', { ...body, ...rest });
        return;
      }
      await this.api.patch(`bills/${id}`, body);
      if (this.actual())
        await this.api.put(`bills/${id}/actual`, { month: this.month(), amount: this.actual() });
    });
    if (!ok) return;
    this.open.set(false);
    this.saved.emit(tr(id ? 'bills.saved' : 'bills.added', { name: name.trim() }));
  }

  protected async remove() {
    if (!(await this.form.run(() => this.api.delete(`bills/${this.billId()}`)))) return;
    this.open.set(false);
    this.saved.emit(tr('bills.removed', { name: this.name() }));
  }
}

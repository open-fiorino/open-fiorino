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
import { Api } from '../../core/api';
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Actions, Button, Check, Dialog, Field, Form, money, quantity, UiInput } from '../../ui';
import type { ReliefPerson, TaxForm } from './relief-model';

export const TAX_FORMS: { value: TaxForm; label: string; short: string }[] = [
  { value: 'scale', label: tr('tax.formScale'), short: tr('tax.formScaleShort') },
  { value: 'linear', label: tr('tax.formLinear'), short: tr('tax.formLinearShort') },
  { value: 'lump', label: tr('tax.formLump'), short: tr('tax.formLumpShort') },
  { value: 'card', label: tr('tax.formCard'), short: tr('tax.formCardShort') },
];
const RATE_NAMES: Record<string, string> = {
  'scale-12': tr('tax.rate12'),
  'scale-32': tr('tax.rate32'),
  'lump-12.5': tr('tax.lumpRate125'),
  'lump-8.5': tr('tax.lumpRate85'),
};

/** The form and rate in a few words: "skala, 12%". */
export function taxRateText(s: ReliefPerson['settings']): string {
  const form = TAX_FORMS.find((f) => f.value === s.form)!.short;
  return s.form === 'card' ? form : `${form}, ${quantity(s.rate)}%`;
}

/** The person's own tax form, rate and business: they set the IKZE deduction and the higher limit. */
@Component({
  selector: 'app-tax-rate-dialog',
  imports: [TranslocoPipe, Actions, Button, Check, Dialog, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'tax.rateAndBusiness' | transloco" [(open)]="open">
      <form [uiForm]="submit" (submitted)="save()">
        <ui-field [label]="'tax.taxForm' | transloco" [hint]="'tax.taxFormHint' | transloco">
          <select uiInput name="form" [ngModel]="form()" (ngModelChange)="pick($event)">
            @for (f of forms; track f.value) {
              <option [ngValue]="f.value">{{ f.label }}</option>
            }
          </select>
        </ui-field>
        @if (options().length > 1) {
          <ui-field [label]="'tax.taxRate' | transloco">
            <select uiInput name="rate" [(ngModel)]="rate">
              @for (r of options(); track r.value) {
                <option [ngValue]="r.value">{{ r.label }}</option>
              }
            </select>
          </ui-field>
        }
        @if (form() === 'card') {
          <p class="meta">{{ 'tax.cardNoRelief' | transloco }}</p>
        }
        @if (business() !== null && (form() === 'scale' || form() === 'lump')) {
          <ui-check
            [label]="'tax.runBusiness' | transloco: { businessLimit: businessLimit() }"
            [(checked)]="firm"
          />
        }
        <ui-actions
          ><button uiButton [busy]="submit.busy()">{{ 'common.save' | transloco }}</button></ui-actions
        >
      </form>
    </ui-dialog>
  `,
})
export class TaxRateDialog {
  private readonly api = inject(Api);
  protected readonly submit = new Submit();
  readonly year = input.required<number>();
  readonly person = input.required<ReliefPerson>();
  /** The IKZE limit of someone running a business; null in years without it. */
  readonly business = input<number | null>(null);
  /** Rates of each form, from the server. */
  readonly rates = input.required<Record<TaxForm, number[]>>();
  readonly open = model(false);
  readonly saved = output();
  protected readonly forms = TAX_FORMS;
  protected readonly form = signal<TaxForm>('scale');
  protected readonly options = computed(() =>
    this.rates()[this.form()].map((r) => ({
      value: r,
      label: RATE_NAMES[`${this.form()}-${r}`] ?? `${quantity(r)}%`,
    })),
  );
  protected readonly rate = signal(12);
  protected readonly firm = signal(false);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const s = this.person().settings;
        this.form.set(s.form);
        this.rate.set(s.rate);
        this.firm.set(s.business);
        this.submit.reset();
      });
    });
  }

  protected pick(form: TaxForm) {
    this.form.set(form);
    this.rate.set(this.rates()[form][0]!);
  }

  protected businessLimit() {
    return money(this.business() ?? 0, { digits: 0 });
  }

  protected async save() {
    const body = { form: this.form(), rate: this.rate(), business: this.firm() };
    if (!(await this.submit.run(() => this.api.put(`tax/relief/${this.year()}/settings`, body)))) return;
    this.open.set(false);
    this.saved.emit();
  }
}

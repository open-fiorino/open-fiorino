import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Check, Details, Field, Form, money, quantity, UiInput } from '../../ui';
import type { ReliefPerson, TaxForm } from './relief-model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

const FORMS: { value: TaxForm; label: string }[] = [
  { value: 'scale', label: tr('tax.formScale') },
  { value: 'linear', label: tr('tax.formLinear') },
  { value: 'lump', label: tr('tax.formLump') },
  { value: 'card', label: tr('tax.formCard') },
];
const RATE_NAMES: Record<string, string> = {
  'scale-12': tr('tax.rate12'),
  'scale-32': tr('tax.rate32'),
  'lump-12.5': tr('tax.lumpRate125'),
  'lump-8.5': tr('tax.lumpRate85'),
};

/** The person's own tax rate and business: they set the IKZE deduction and the higher limit. */
@Component({
  selector: 'app-ikze-settings',
  imports: [TranslocoPipe, Actions, Button, Check, Details, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-details [label]="'tax.rateAndBusiness' | transloco">
      <form [uiForm]="submit" (submitted)="save()">
        <ui-field [label]="'tax.taxForm' | transloco" [hint]="'tax.taxFormHint' | transloco">
          <select uiInput name="form" [ngModel]="form()" (ngModelChange)="pick($event)">
            @for (f of forms; track f.value) {
              <option [ngValue]="f.value">{{ f.label }}</option>
            }
          </select>
        </ui-field>
        @if (options().length > 1) {
          <ui-field
            [label]="'tax.taxRate' | transloco"
            [hint]="form() === 'lump' ? ('tax.lumpNote' | transloco) : ''"
          >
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
          ><button uiButton="secondary" [busy]="submit.busy()">
            {{ 'common.save' | transloco }}
          </button></ui-actions
        >
      </form>
    </ui-details>
  `,
})
export class IkzeSettings {
  private readonly api = inject(Api);
  protected readonly submit = new Submit();
  readonly year = input.required<number>();
  readonly person = input.required<ReliefPerson>();
  readonly business = input<number | null>(null);
  readonly saved = output();
  /** Rates of each form, from the server. */
  readonly rates = input.required<Record<TaxForm, number[]>>();
  protected readonly forms = FORMS;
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
      const s = this.person().settings;
      this.form.set(s.form);
      this.rate.set(s.rate);
      this.firm.set(s.business);
    });
  }

  protected pick(form: TaxForm) {
    this.form.set(form);
    this.rate.set(this.rates()[form][0]);
  }

  protected businessLimit() {
    return money(this.business() ?? 0, { digits: 0 });
  }

  protected async save() {
    const body = { form: this.form(), rate: this.rate(), business: this.firm() };
    if (await this.submit.run(() => this.api.put(`tax/relief/${this.year()}/settings`, body)))
      this.saved.emit();
  }
}

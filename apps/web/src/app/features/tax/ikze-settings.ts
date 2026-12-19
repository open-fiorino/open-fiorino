import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Check, Details, Field, Form, money, UiInput } from '../../ui';
import type { ReliefPerson } from './relief-model';

const RATES = [
  { value: 12, label: '12% (skala, pierwszy próg)' },
  { value: 32, label: '32% (skala, drugi próg)' },
  { value: 19, label: '19% (podatek liniowy)' },
];

/** The person's own tax rate and business: they set the IKZE deduction and the higher limit. */
@Component({
  selector: 'app-ikze-settings',
  imports: [Actions, Button, Check, Details, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-details label="Stawka podatku i firma">
      <form [uiForm]="form" (submitted)="save()">
        <ui-field label="Stawka podatku dochodowego">
          <select uiInput name="rate" [(ngModel)]="rate">
            @for (r of rates; track r.value) {
              <option [ngValue]="r.value">{{ r.label }}</option>
            }
          </select>
        </ui-field>
        @if (business() !== null) {
          <ui-check
            [label]="'Prowadzę firmę, więc mam wyższy limit (' + businessLimit() + ')'"
            [(checked)]="firm"
          />
        }
        <ui-actions><button uiButton="secondary" [busy]="form.busy()">Zapisz</button></ui-actions>
      </form>
    </ui-details>
  `,
})
export class IkzeSettings {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly year = input.required<number>();
  readonly person = input.required<ReliefPerson>();
  readonly business = input<number | null>(null);
  readonly saved = output();
  protected readonly rates = RATES;
  protected readonly rate = signal(12);
  protected readonly firm = signal(false);

  constructor() {
    effect(() => {
      const s = this.person().settings;
      this.rate.set(s.rate);
      this.firm.set(s.business);
    });
  }

  protected businessLimit() {
    return money(this.business() ?? 0, { digits: 0 });
  }

  protected async save() {
    const body = { rate: this.rate(), business: this.firm() };
    if (await this.form.run(() => this.api.put(`tax/relief/${this.year()}/settings`, body)))
      this.saved.emit();
  }
}

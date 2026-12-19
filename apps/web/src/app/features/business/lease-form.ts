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
import { Actions, Button, Dialog, Field, Form, UiInput } from '../../ui';

/** A lease contract of a business, from its schedule. */
@Component({
  selector: 'app-lease-form',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Dodaj leasing" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <div class="form-grid">
          <ui-field label="Co jest w leasingu">
            <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
          </ui-field>
          <ui-field label="Firma leasingowa">
            <input uiInput name="lessor" maxlength="60" [(ngModel)]="lessor" />
          </ui-field>
          <ui-field label="Pierwsza rata">
            <input uiInput type="date" name="firstDue" required [(ngModel)]="firstDue" />
          </ui-field>
          <ui-field label="Liczba rat">
            <input
              uiInput
              name="months"
              type="number"
              inputmode="numeric"
              min="1"
              max="120"
              step="1"
              required
              [(ngModel)]="months"
            />
          </ui-field>
          <ui-field label="Rata miesięczna bez VAT" suffix="zł">
            <input
              uiInput
              name="installment"
              type="number"
              inputmode="decimal"
              min="0.01"
              step="0.01"
              required
              [(ngModel)]="installment"
            />
          </ui-field>
          <ui-field label="Wykup bez VAT" suffix="zł" hint="Po ostatniej racie. Puste pole: bez wykupu.">
            <input
              uiInput
              name="buyout"
              type="number"
              inputmode="decimal"
              min="0"
              step="0.01"
              [(ngModel)]="buyout"
            />
          </ui-field>
        </div>
        <ui-actions><button uiButton [busy]="form.busy()">Dodaj leasing</button></ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class LeaseForm {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly open = model(false);
  readonly businessId = input.required<number>();
  readonly saved = output<string>();

  protected readonly name = signal('');
  protected readonly lessor = signal('');
  protected readonly firstDue = signal('');
  protected readonly months = signal<number | null>(null);
  protected readonly installment = signal<number | null>(null);
  protected readonly buyout = signal<number | null>(null);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.name.set('');
        this.lessor.set('');
        this.firstDue.set('');
        this.months.set(null);
        this.installment.set(null);
        this.buyout.set(null);
        this.form.reset();
      });
    });
  }

  protected async save() {
    const body = {
      name: this.name(),
      lessor: this.lessor(),
      firstDue: this.firstDue(),
      months: Number(this.months()),
      installment: Number(this.installment()),
      buyout: Number(this.buyout() ?? 0),
    };
    if (!(await this.form.run(() => this.api.post(`businesses/${this.businessId()}/leases`, body)))) return;
    this.open.set(false);
    this.saved.emit(`Leasing ${body.name.trim()} dodany. Jego raty są w terminach płatności.`);
  }
}

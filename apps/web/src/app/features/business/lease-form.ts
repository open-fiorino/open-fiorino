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
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** A lease contract of a business, from its schedule. */
@Component({
  selector: 'app-lease-form',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'business.addLease' | transloco" [(open)]="open">
      <form [uiForm]="form" (submitted)="save()">
        <div class="form-grid">
          <ui-field [label]="'business.leasedItem' | transloco">
            <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
          </ui-field>
          <ui-field [label]="'business.lessor' | transloco">
            <input uiInput name="lessor" maxlength="60" [(ngModel)]="lessor" />
          </ui-field>
          <ui-field [label]="'business.firstInstallment' | transloco">
            <input uiInput type="date" name="firstDue" required [(ngModel)]="firstDue" />
          </ui-field>
          <ui-field [label]="'common.installmentCount' | transloco">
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
          <ui-field [label]="'business.installmentNet' | transloco" [suffix]="'common.currency' | transloco">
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
          <ui-field
            [label]="'business.buyoutNet' | transloco"
            [suffix]="'common.currency' | transloco"
            [hint]="'business.buyoutHint' | transloco"
          >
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
        <ui-actions
          ><button uiButton [busy]="form.busy()">{{ 'business.addLease' | transloco }}</button></ui-actions
        >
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
    this.saved.emit(tr('business.leaseAdded', { name: body.name.trim() }));
  }
}

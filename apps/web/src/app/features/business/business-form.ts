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
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Check, Dialog, Field, Form, UiInput } from '../../ui';
import {
  type Business,
  type BusinessAccount,
  rate,
  TAX_FORMS,
  type TaxForm,
  VAT_KINDS,
  type VatKind,
  ZUS_KINDS,
  type ZusKind,
} from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { tr } from '../../core/i18n';

/** Adds a business or changes the settings of one; removal too. */
@Component({
  selector: 'app-business-form',
  imports: [TranslocoPipe, Actions, Button, Check, Dialog, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog
      [heading]="
        business()
          ? ('business.settingsOf' | transloco: { name: business()!.name })
          : ('business.addBusiness' | transloco)
      "
      [(open)]="open"
    >
      @if (confirming() && business(); as b) {
        <p>{{ 'business.confirmRemove' | transloco: { name: b.name } }}</p>
        <form [uiForm]="removal" (submitted)="remove(b)">
          <ui-actions>
            <button uiButton="danger" [busy]="removal.busy()">{{ 'business.remove' | transloco }}</button>
            <button uiButton="link" type="button" (click)="confirming.set(false)">
              {{ 'common.cancel' | transloco }}
            </button>
          </ui-actions>
        </form>
      } @else {
        <form [uiForm]="form" (submitted)="save()">
          <div class="form-grid">
            <ui-field [label]="'business.name' | transloco">
              <input uiInput name="name" required maxlength="60" [(ngModel)]="name" />
            </ui-field>
            <ui-field [label]="'business.account' | transloco" [hint]="'business.accountHint' | transloco">
              <select uiInput name="accountId" [(ngModel)]="accountId">
                <option [ngValue]="null">{{ 'business.noAccount' | transloco }}</option>
                @for (a of accounts(); track a.id) {
                  <option [ngValue]="a.id" [disabled]="taken(a)">
                    {{ a.name }}{{ taken(a) ? ('business.otherBusinessAccount' | transloco) : '' }}
                  </option>
                }
              </select>
            </ui-field>
            <ui-field [label]="'business.taxForm' | transloco" [hint]="'business.taxFormHint' | transloco">
              <select uiInput name="tax" [(ngModel)]="tax">
                @for (o of taxForms; track o.value) {
                  <option [ngValue]="o.value">{{ o.label }}</option>
                }
              </select>
            </ui-field>
            @if (tax() === 'lump') {
              <ui-field
                [label]="'business.lumpRate' | transloco"
                [hint]="'business.lumpRateHint' | transloco"
              >
                <select uiInput name="lumpRate" required [(ngModel)]="lumpRate">
                  @for (r of lumpRates(); track r) {
                    <option [ngValue]="r">{{ rate(r) }}</option>
                  }
                </select>
              </ui-field>
            }
            <ui-field [label]="'business.zus' | transloco">
              <select uiInput name="zus" [(ngModel)]="zus">
                @for (o of zusKinds; track o.value) {
                  <option [ngValue]="o.value">{{ o.label }}</option>
                }
              </select>
            </ui-field>
            @if (zus() === 'small_plus') {
              <ui-field [label]="'business.zusBase' | transloco" [suffix]="'common.currency' | transloco">
                <input
                  uiInput
                  name="zusBase"
                  type="number"
                  inputmode="decimal"
                  min="0.01"
                  step="0.01"
                  required
                  [(ngModel)]="zusBase"
                />
              </ui-field>
            }
            <ui-field [label]="'business.vat' | transloco">
              <select uiInput name="vat" [(ngModel)]="vat">
                @for (o of vatKinds; track o.value) {
                  <option [ngValue]="o.value">{{ o.label }}</option>
                }
              </select>
            </ui-field>
          </div>
          <ui-check [label]="'business.sickness' | transloco" [(checked)]="sickness" />
          <ui-actions>
            <button uiButton [busy]="form.busy()">
              {{ business() ? ('common.save' | transloco) : ('business.addBusiness' | transloco) }}
            </button>
            @if (business()) {
              <button uiButton="link" type="button" (click)="confirming.set(true)">
                {{ 'business.remove' | transloco }}
              </button>
            }
          </ui-actions>
        </form>
      }
    </ui-dialog>
  `,
})
export class BusinessForm {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  protected readonly removal = new Submit();
  readonly open = model(false);
  readonly business = input<Business | null>(null);
  readonly accounts = input<BusinessAccount[]>([]);
  readonly lumpRates = input<number[]>([]);
  readonly saved = output<{ id: number; message: string }>();
  readonly removed = output<string>();

  protected readonly taxForms = TAX_FORMS;
  protected readonly zusKinds = ZUS_KINDS;
  protected readonly vatKinds = VAT_KINDS;
  protected readonly rate = rate;

  protected readonly name = signal('');
  protected readonly accountId = signal<number | null>(null);
  protected readonly tax = signal<TaxForm>('lump');
  protected readonly lumpRate = signal<number | null>(12);
  protected readonly zus = signal<ZusKind>('start');
  protected readonly zusBase = signal<number | null>(null);
  protected readonly sickness = signal(false);
  protected readonly vat = signal<VatKind>('exempt');
  protected readonly confirming = signal(false);

  private readonly editedId = computed(() => this.business()?.id ?? null);
  protected readonly taken = (a: BusinessAccount) =>
    a.businessId !== null && a.businessId !== this.editedId();

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const b = this.business();
        const rates = this.lumpRates();
        this.name.set(b?.name ?? '');
        this.accountId.set(b?.accountId ?? null);
        this.tax.set(b?.tax ?? 'lump');
        this.lumpRate.set(b?.lumpRate ?? (rates.includes(12) ? 12 : (rates[0] ?? null)));
        this.zus.set(b?.zus ?? 'start');
        this.zusBase.set(b?.zusBase ?? null);
        this.sickness.set(b?.sickness ?? false);
        this.vat.set(b?.vat ?? 'exempt');
        this.confirming.set(false);
        this.form.reset();
        this.removal.reset();
      });
    });
  }

  protected async save() {
    const b = this.business();
    const body = {
      name: this.name(),
      accountId: this.accountId(),
      tax: this.tax(),
      lumpRate: this.tax() === 'lump' ? this.lumpRate() : null,
      zus: this.zus(),
      zusBase: this.zus() === 'small_plus' ? Number(this.zusBase()) : null,
      sickness: this.sickness(),
      vat: this.vat(),
    };
    let id = b?.id ?? 0;
    const ok = await this.form.run(async () => {
      if (b) await this.api.put(`businesses/${b.id}`, body);
      else id = (await this.api.post<{ id: number }>('businesses', body)).id;
    });
    if (!ok) return;
    this.open.set(false);
    const name = body.name.trim();
    this.saved.emit({
      id,
      message: b ? tr('business.saved', { name }) : tr('business.added', { name }),
    });
  }

  protected async remove(b: Business) {
    if (!(await this.removal.run(() => this.api.delete(`businesses/${b.id}`)))) return;
    this.open.set(false);
    this.removed.emit(tr('business.removed', { name: b.name }));
  }
}

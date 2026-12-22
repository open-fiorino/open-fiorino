import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  model,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, UiInput, UiNumber } from '../../ui';
import {
  type AssetClass,
  CLASS_NAMES,
  type Mix,
  type MixInstrument,
  type Region,
  REGION_NAMES,
} from './model';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';

type Plan = Record<AssetClass, number>;

@Component({
  selector: 'app-plan-dialog',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, UiInput, UiNumber],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'investments.portfolioPlan' | transloco" [(open)]="open">
      <p>{{ 'investments.portfolioPlanText' | transloco }}</p>
      <form [uiForm]="form" (submitted)="save()">
        <div class="form-grid">
          @for (c of classes; track c.key) {
            <ui-field [label]="c.label + ', %'">
              <input
                uiInput
                uiNumber
                inputmode="numeric"
                required
                min="0"
                max="100"
                step="1"
                [name]="c.key"
                [ngModel]="plan()[c.key]"
                (ngModelChange)="set(c.key, $event)"
              />
            </ui-field>
          }
        </div>
        <p class="meta" aria-live="polite">{{ 'investments.sumPercent' | transloco: { sum: sum() } }}</p>
        <ui-actions>
          <button uiButton [busy]="form.busy()">{{ 'investments.savePlan' | transloco }}</button>
          @if (current()) {
            <button uiButton="secondary" type="button" (click)="clear()">
              {{ 'investments.removePlan' | transloco }}
            </button>
          }
        </ui-actions>
      </form>
    </ui-dialog>
  `,
})
export class PlanDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly current = input<Plan | null>(null);
  readonly open = model(false);
  readonly saved = output();
  protected readonly classes = (Object.keys(CLASS_NAMES) as AssetClass[]).map((key) => ({
    key,
    label: CLASS_NAMES[key],
  }));
  protected readonly plan = linkedSignal<Plan>(
    () => this.current() ?? { stock: 0, fund: 100, bond: 0, cash: 0 },
  );
  protected readonly sum = computed(() =>
    Object.values(this.plan()).reduce((s, v) => s + (Number(v) || 0), 0),
  );

  constructor() {
    effect(() => {
      if (this.open()) this.form.reset();
    });
  }

  protected set(key: AssetClass, value: number | null) {
    this.plan.update((p) => ({ ...p, [key]: value ?? 0 }));
  }

  protected async save() {
    if (!(await this.form.run(() => this.api.put('investments/plan', this.plan())))) return;
    this.open.set(false);
    this.saved.emit();
  }

  protected async clear() {
    if (!(await this.form.run(() => this.api.delete('investments/plan')))) return;
    this.open.set(false);
    this.saved.emit();
  }
}

@Component({
  selector: 'app-note-dialog',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'investments.classAndRegion' | transloco" [(open)]="open">
      <p>
        {{ 'investments.classAndRegionText' | transloco }}
      </p>
      <form [uiForm]="form" (submitted)="save()">
        <ui-field [label]="'investments.assetScreen' | transloco">
          <select uiInput name="instrument" [ngModel]="id()" (ngModelChange)="id.set($event)">
            @for (i of instruments(); track i.instrumentId) {
              <option [ngValue]="i.instrumentId">{{ i.name }}</option>
            }
          </select>
        </ui-field>
        <ui-field [label]="'investments.assetClass' | transloco">
          <select uiInput name="assetClass" [ngModel]="assetClass()" (ngModelChange)="assetClass.set($event)">
            <option [ngValue]="null">
              {{ 'investments.bySource' | transloco: { assetClass: className(picked()?.assetClass) } }}
            </option>
            @for (c of classes; track c[0]) {
              <option [ngValue]="c[0]">{{ c[1] }}</option>
            }
          </select>
        </ui-field>
        <ui-field [label]="'investments.region' | transloco">
          <select uiInput name="region" [ngModel]="region()" (ngModelChange)="region.set($event)">
            <option [ngValue]="null">{{ 'investments.byExchange' | transloco }}</option>
            @for (r of regions; track r[0]) {
              <option [ngValue]="r[0]">{{ r[1] }}</option>
            }
          </select>
        </ui-field>
        <ui-actions
          ><button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button></ui-actions
        >
      </form>
    </ui-dialog>
  `,
})
export class NoteDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly mix = input<Mix | null>(null);
  readonly open = model(false);
  readonly saved = output();
  protected readonly instruments = computed(() => this.mix()?.instruments ?? []);
  /** The first fund without a region is what most likely needs one. */
  protected readonly id = linkedSignal<number | null>(() => {
    const list = this.instruments();
    return (list.find((i) => i.region === null) ?? list[0])?.instrumentId ?? null;
  });
  protected readonly picked = computed<MixInstrument | undefined>(() =>
    this.instruments().find((i) => i.instrumentId === this.id()),
  );
  protected readonly assetClass = linkedSignal(() => this.picked()?.noted.assetClass ?? null);
  protected readonly region = linkedSignal<Region | null>(() => this.picked()?.noted.region ?? null);
  protected readonly classes = Object.entries(CLASS_NAMES).filter(([k]) => k !== 'cash');
  protected readonly regions = Object.entries(REGION_NAMES).filter(([k]) => k !== 'unknown');

  constructor() {
    effect(() => {
      if (this.open()) this.form.reset();
    });
  }

  protected className(c: AssetClass | undefined) {
    return c ? CLASS_NAMES[c].toLowerCase() : '';
  }

  protected async save() {
    const body = { assetClass: this.assetClass(), region: this.region() };
    if (!(await this.form.run(() => this.api.put(`investments/instruments/${this.id()}/note`, body)))) return;
    this.open.set(false);
    this.saved.emit();
  }
}

@Component({
  selector: 'app-benchmark-dialog',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'investments.marketFund' | transloco" [(open)]="open">
      <p>
        {{ 'investments.marketFundText' | transloco }}
      </p>
      <form [uiForm]="form" (submitted)="save(symbol().trim() || null)">
        <ui-field
          [label]="'investments.priceSymbol' | transloco: { name: store.p()?.prices?.name }"
          [example]="
            (store.p()?.prices?.source === 'eodhd' ? 'investments.fundEodhd' : 'investments.marketFundHint')
              | transloco
          "
        >
          <input
            uiInput
            name="priceSymbol"
            autocapitalize="characters"
            autocomplete="off"
            [(ngModel)]="symbol"
          />
        </ui-field>
        <ui-actions
          ><button uiButton [busy]="form.busy()">{{ 'common.save' | transloco }}</button></ui-actions
        >
      </form>
    </ui-dialog>
  `,
})
export class BenchmarkDialog {
  protected readonly store = inject(InvestmentsStore);
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly current = input('');
  readonly open = model(false);
  readonly saved = output();
  protected readonly symbol = signal('');

  constructor() {
    effect(() => {
      if (!this.open()) return;
      this.symbol.set(this.current());
      this.form.reset();
    });
  }

  protected async save(priceSymbol: string | null) {
    if (!(await this.form.run(() => this.api.put('investments/benchmark', { priceSymbol })))) return;
    this.open.set(false);
    this.saved.emit();
  }
}

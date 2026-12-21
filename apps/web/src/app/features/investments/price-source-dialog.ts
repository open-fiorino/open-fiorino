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
import { tr } from '../../core/i18n';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, Segmented, UiInput } from '../../ui';
import type { Holding, PriceSource } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { TypedPrices } from './typed-prices';

/** Two ways to put a price right: the symbol at the source in use, or a price typed in. */
@Component({
  selector: 'app-price-source-dialog',
  imports: [
    TranslocoPipe,
    Actions,
    Button,
    Dialog,
    Field,
    Form,
    FormsModule,
    Segmented,
    TypedPrices,
    UiInput,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'investments.pricesOfShare' | transloco: { name: holding()?.name }" [(open)]="open">
      @if (asked()) {
        <ui-segmented [label]="'investments.priceSource' | transloco" [options]="ways" [(value)]="way" />
      }
      @if (asked() && way() === 'symbol') {
        <form [uiForm]="form" (submitted)="save(symbol().trim() || null)">
          <p>
            {{
              'investments.priceSourceText' | transloco: { symbol: holding()?.symbol, name: source()?.name }
            }}
          </p>
          <ui-field
            [label]="'investments.priceSymbol' | transloco: { name: source()?.name }"
            [example]="
              (source()?.source === 'eodhd' ? 'investments.symbolEodhd' : 'investments.symbolYahoo')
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
            ><button uiButton [busy]="form.busy()">
              {{ 'investments.saveAndLoad' | transloco }}
            </button></ui-actions
          >
        </form>
      } @else if (holding(); as h) {
        <app-typed-prices [instrument]="h.instrumentId" (saved)="saved.emit()" />
      }
    </ui-dialog>
  `,
})
export class PriceSourceDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly holding = input<Holding | null>(null);
  readonly source = input<PriceSource | null>(null);
  /** What the person came for. */
  readonly start = input<'symbol' | 'typed'>('symbol');
  readonly open = model(false);
  readonly saved = output();
  protected readonly symbol = signal('');
  /** Somebody is asked about shares on this server. */
  protected readonly asked = computed(() => (this.source()?.source ?? 'off') !== 'off');
  protected readonly ways = [
    { value: 'symbol' as const, label: tr('investments.symbolAtSource') },
    { value: 'typed' as const, label: tr('investments.typedPrice') },
  ];
  protected readonly way = linkedSignal<unknown, 'symbol' | 'typed'>({
    source: () => [this.holding(), this.start()],
    computation: () => this.start(),
  });

  constructor() {
    effect(() => {
      this.symbol.set(this.holding()?.priceSymbol ?? '');
      this.form.reset();
    });
  }

  protected async save(priceSymbol: string | null) {
    const url = `investments/instruments/${this.holding()!.instrumentId}`;
    if (!(await this.form.run(() => this.api.patch(url, { priceSymbol })))) return;
    this.open.set(false);
    this.saved.emit();
  }
}

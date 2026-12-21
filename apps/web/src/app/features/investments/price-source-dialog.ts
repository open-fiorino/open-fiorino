import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Submit } from '../../core/submit';
import { Actions, Button, Dialog, Field, Form, UiInput } from '../../ui';
import type { Holding } from './model';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  selector: 'app-price-source-dialog',
  imports: [TranslocoPipe, Actions, Button, Dialog, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog [heading]="'investments.priceSource' | transloco" [(open)]="open">
      <p>
        {{ 'investments.priceSourceIntro' | transloco }} <strong>{{ holding()?.name }}</strong>
        {{ 'investments.priceSourceText' | transloco: { symbol: holding()?.symbol } }}
      </p>
      <form [uiForm]="form" (submitted)="save(symbol().trim() || null)">
        <ui-field
          [label]="'investments.yahooSymbol' | transloco"
          [example]="'investments.priceSourceHint' | transloco"
        >
          <input
            uiInput
            name="yahooSymbol"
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
    </ui-dialog>
  `,
})
export class PriceSourceDialog {
  private readonly api = inject(Api);
  protected readonly form = new Submit();
  readonly holding = input<Holding | null>(null);
  readonly open = model(false);
  readonly saved = output();
  protected readonly symbol = signal('');

  constructor() {
    effect(() => {
      this.symbol.set(this.holding()?.yahooSymbol ?? '');
      this.form.reset();
    });
  }

  protected async save(yahooSymbol: string | null) {
    const url = `investments/instruments/${this.holding()!.instrumentId}`;
    if (!(await this.form.run(() => this.api.patch(url, { yahooSymbol })))) return;
    this.open.set(false);
    this.saved.emit();
  }
}

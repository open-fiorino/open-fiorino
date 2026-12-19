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

@Component({
  selector: 'app-price-source-dialog',
  imports: [Actions, Button, Dialog, Field, Form, FormsModule, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Źródło cen" [(open)]="open">
      <p>
        Nie udało się pobrać aktualnych cen dla <strong>{{ holding()?.name }}</strong> ({{
          holding()?.symbol
        }}). Liczymy po ostatniej znanej cenie. Jeśli spółka zmieniła nazwę lub symbol, podaj jej symbol z
        serwisu Yahoo Finance.
      </p>
      <form [uiForm]="form" (submitted)="save(symbol().trim() || null)">
        <ui-field
          label="Symbol w Yahoo Finance"
          hint="Na przykład CDR.WA dla GPW albo AAPL dla USA. Puste pole przywraca symbol automatyczny."
        >
          <input
            uiInput
            name="yahooSymbol"
            autocapitalize="characters"
            autocomplete="off"
            [(ngModel)]="symbol"
          />
        </ui-field>
        <ui-actions><button uiButton [busy]="form.busy()">Zapisz i pobierz ceny</button></ui-actions>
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

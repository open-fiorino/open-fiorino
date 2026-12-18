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
import { Api, errorText } from '../../core/api';
import { Button, Dialog, Field, Notice, UiInput } from '../../ui';
import type { Holding } from './model';

@Component({
  selector: 'app-price-source-dialog',
  imports: [FormsModule, Dialog, Field, UiInput, Button, Notice],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-dialog heading="Źródło cen" [(open)]="open">
      <p>
        Nie udało się pobrać aktualnych cen dla <strong>{{ holding()?.name }}</strong> ({{
          holding()?.symbol
        }}). Liczymy po ostatniej znanej cenie. Jeśli spółka zmieniła nazwę lub symbol, podaj jej symbol z
        serwisu Yahoo Finance.
      </p>
      <form class="stack" (ngSubmit)="save(symbol().trim() || null)">
        <ui-field
          label="Symbol w Yahoo Finance"
          hint="Na przykład CDR.WA dla GPW albo AAPL dla USA. Puste pole przywraca symbol automatyczny."
        >
          <input uiInput name="symbol" autocapitalize="characters" autocomplete="off" [(ngModel)]="symbol" />
        </ui-field>
        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }
        <button uiButton [disabled]="busy()">Zapisz i pobierz ceny</button>
      </form>
    </ui-dialog>
  `,
})
export class PriceSourceDialog {
  private readonly api = inject(Api);
  readonly holding = input<Holding | null>(null);
  readonly open = model(false);
  readonly saved = output();
  protected readonly symbol = signal('');
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  constructor() {
    effect(() => {
      this.symbol.set(this.holding()?.yahooSymbol ?? '');
      this.error.set('');
    });
  }

  protected async save(yahooSymbol: string | null) {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.patch(`investments/instruments/${this.holding()!.instrumentId}`, { yahooSymbol });
      this.open.set(false);
      this.saved.emit();
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}

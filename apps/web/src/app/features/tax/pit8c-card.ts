import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, errorText } from '../../core/api';
import { Button, Card, Field, MoneyPipe, Notice, UiInput } from '../../ui';
import type { Pit38 } from './model';

/** PIT-8C from the broker typed in by hand and set against what the app counted. */
@Component({
  selector: 'app-pit8c-card',
  imports: [Button, Card, Field, FormsModule, MoneyPipe, Notice, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Porównanie z PIT-8C" lead="Przepisz kwoty z części D informacji od biura maklerskiego.">
      <form class="stack" (ngSubmit)="save()">
        <div class="form-grid no-print">
          <ui-field label="Przychód z PIT-8C" suffix="zł">
            <input
              uiInput
              type="number"
              name="revenue"
              min="0"
              step="0.01"
              inputmode="decimal"
              [(ngModel)]="revenue"
            />
          </ui-field>
          <ui-field label="Koszty z PIT-8C" suffix="zł">
            <input
              uiInput
              type="number"
              name="cost"
              min="0"
              step="0.01"
              inputmode="decimal"
              [(ngModel)]="cost"
            />
          </ui-field>
        </div>
        @if (error()) {
          <ui-notice kind="error">{{ error() }}</ui-notice>
        }
        <button uiButton="secondary" class="no-print" [busy]="busy()" [disabled]="busy()">Porównaj</button>
      </form>
      @if (data().pit8c; as p) {
        <dl class="compare num">
          @if (p.revenue !== null) {
            <dt>Przychód</dt>
            <dd>
              PIT-8C {{ p.revenue | money }}, u nas {{ data().revenue | money }}:
              <strong>{{ diffText(p.revenueDiff!) }}</strong>
            </dd>
          }
          @if (p.cost !== null) {
            <dt>Koszty</dt>
            <dd>
              PIT-8C {{ p.cost | money }}, u nas {{ data().cost | money }}:
              <strong>{{ diffText(p.costDiff!) }}</strong>
            </dd>
          }
        </dl>
        @if (p.revenueDiff || p.costDiff) {
          <p class="meta">
            Różnica bywa, gdy w aplikacji brakuje części historii albo biuro inaczej liczy prowizje i kursy.
            Do zeznania wpisuje się kwoty, które da się udokumentować.
          </p>
        }
      }
    </ui-card>
  `,
  styles: `
    .compare {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 6px 12px;
      margin: 16px 0 0;
    }
    dt {
      color: var(--text-2);
    }
    dd {
      margin: 0;
    }
  `,
})
export class Pit8cCard {
  readonly data = input.required<Pit38>();
  readonly changed = output();
  private readonly api = inject(Api);
  protected readonly revenue = signal<number | null>(null);
  protected readonly cost = signal<number | null>(null);
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  constructor() {
    effect(() => {
      const p = this.data().pit8c;
      this.revenue.set(p?.revenue ?? null);
      this.cost.set(p?.cost ?? null);
    });
  }

  protected diffText(diff: number) {
    if (Math.abs(diff) < 0.005) return 'zgodne';
    const abs = Math.abs(diff).toLocaleString('pl-PL', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return diff > 0 ? `u nas więcej o ${abs} zł` : `u nas mniej o ${abs} zł`;
  }

  protected async save() {
    this.error.set('');
    this.busy.set(true);
    try {
      await this.api.put(`tax/pit38/${this.data().year}/pit8c`, {
        revenue: this.revenue() ?? null,
        cost: this.cost() ?? null,
      });
      this.changed.emit();
    } catch (e) {
      this.error.set(errorText(e));
    } finally {
      this.busy.set(false);
    }
  }
}

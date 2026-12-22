import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Fold, Field, Form, MoneyPipe, UiInput, UiNumber } from '../../ui';
import type { Pit38 } from './model';
import { TranslocoPipe } from '@jsverse/transloco';
import { locale, tr } from '../../core/i18n';

/** PIT-8C from the broker typed in by hand and set against what the app counted. */
@Component({
  selector: 'app-pit8c-card',
  imports: [TranslocoPipe, Actions, Button, Fold, Field, Form, FormsModule, MoneyPipe, UiInput, UiNumber],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-fold
      [open]="!!data().pit8c"
      [heading]="'tax.pit8cComparison' | transloco"
      [lead]="canImport() ? ('tax.pit8cLead' | transloco) : ('tax.pit8cViewer' | transloco)"
    >
      @if (canImport()) {
        <form class="no-print" [uiForm]="form" (submitted)="save()">
          <div class="form-grid">
            <ui-field [label]="'tax.pit8cRevenue' | transloco" [suffix]="'common.currency' | transloco">
              <input
                uiInput
                uiNumber
                name="revenue"
                min="0"
                step="0.01"
                inputmode="decimal"
                [(ngModel)]="revenue"
              />
            </ui-field>
            <ui-field [label]="'tax.pit8cCosts' | transloco" [suffix]="'common.currency' | transloco">
              <input
                uiInput
                uiNumber
                name="cost"
                min="0"
                step="0.01"
                inputmode="decimal"
                [(ngModel)]="cost"
              />
            </ui-field>
          </div>
          <ui-actions
            ><button uiButton="secondary" [busy]="form.busy()">
              {{ 'tax.compare' | transloco }}
            </button></ui-actions
          >
        </form>
      } @else if (!data().pit8c) {
        <p class="meta">{{ 'tax.pit8cEmpty' | transloco }}</p>
      }
      @if (data().pit8c; as p) {
        <dl class="compare num">
          @if (p.revenue !== null) {
            <dt>{{ 'tax.revenue' | transloco }}</dt>
            <dd>
              {{
                'tax.pit8cRevenueLine'
                  | transloco: { theirs: (p.revenue | money), ours: (data().revenue | money) }
              }}
              <strong>{{ diffText(p.revenueDiff!) }}</strong>
            </dd>
          }
          @if (p.cost !== null) {
            <dt>{{ 'tax.costs' | transloco }}</dt>
            <dd>
              {{
                'tax.pit8cCostsLine' | transloco: { theirs: (p.cost | money), ours: (data().cost | money) }
              }}
              <strong>{{ diffText(p.costDiff!) }}</strong>
            </dd>
          }
        </dl>
        @if (p.revenueDiff || p.costDiff) {
          <p class="meta">
            {{ 'tax.pit8cDifference' | transloco }}
          </p>
        }
      }
    </ui-fold>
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
  protected readonly canImport = inject(Auth).canImport;
  protected readonly revenue = signal<number | null>(null);
  protected readonly cost = signal<number | null>(null);
  protected readonly form = new Submit();

  constructor() {
    effect(() => {
      const p = this.data().pit8c;
      this.revenue.set(p?.revenue ?? null);
      this.cost.set(p?.cost ?? null);
    });
  }

  protected diffText(diff: number) {
    if (Math.abs(diff) < 0.005) return tr('tax.matches');
    const abs = Math.abs(diff).toLocaleString(locale(), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return diff > 0 ? tr('tax.weHaveMore', { abs }) : tr('tax.weHaveLess', { abs });
  }

  protected async save() {
    const body = { revenue: this.revenue() ?? null, cost: this.cost() ?? null };
    if (await this.form.run(() => this.api.put(`tax/pit38/${this.data().year}/pit8c`, body)))
      this.changed.emit();
  }
}

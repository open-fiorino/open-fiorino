import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api';
import { Auth } from '../../core/auth';
import { Submit } from '../../core/submit';
import { Actions, Button, Card, Details, Field, Form, Icon, MoneyPipe, Pill, Table, UiInput } from '../../ui';
import type { Pit38 } from './model';

/** Losses of the five years before: counted from the history or typed in, and what this year deducts. */
@Component({
  selector: 'app-losses-card',
  imports: [Actions, Button, Card, Details, Field, Form, FormsModule, Icon, MoneyPipe, Pill, Table, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ui-card heading="Straty z lat ubiegłych" [lead]="'Z lat ' + (data().year - 5) + '–' + (data().year - 1)">
      @if (data().losses.length) {
        <ui-table>
          <table>
            <thead>
              <tr>
                <th scope="col">Rok</th>
                <th scope="col" class="right">Strata</th>
                <th scope="col" class="right">Zostało</th>
                <th scope="col" class="right">Odliczamy</th>
                <th scope="col"><span class="visually-hidden">Akcje</span></th>
              </tr>
            </thead>
            <tbody>
              @for (l of data().losses; track l.year) {
                <tr>
                  <td class="lead">
                    {{ l.year }}
                    <ui-pill>{{ l.source === 'manual' ? 'wpisana' : 'policzona' }}</ui-pill>
                  </td>
                  <td class="right num nowrap" data-label="Strata">{{ l.amount | money }}</td>
                  <td class="right num nowrap" data-label="Zostało">{{ l.left | money }}</td>
                  <td class="right num nowrap" data-label="Odliczamy">{{ l.used | money }}</td>
                  <td class="right no-print">
                    @if (l.source === 'manual' && canWrite()) {
                      <button
                        uiButton="ghost"
                        type="button"
                        [attr.aria-label]="'Usuń stratę z ' + l.year"
                        (click)="remove(l.year)"
                      >
                        <ui-icon name="trash" />
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </ui-table>
      } @else {
        <p class="meta">Brak strat do odliczenia.</p>
      }

      @if (canWrite()) {
        <form class="no-print" [uiForm]="form" (submitted)="save()">
          <p class="meta">Strata sprzed historii w aplikacji albo inna niż policzona? Wpisz ją z zeznania.</p>
          <div class="form-grid">
            <ui-field label="Rok straty">
              <select uiInput name="year" [(ngModel)]="lossYear">
                @for (y of lossYears(); track y) {
                  <option [ngValue]="y">{{ y }}</option>
                }
              </select>
            </ui-field>
            <ui-field label="Strata" suffix="zł">
              <input
                uiInput
                type="number"
                name="amount"
                min="0"
                step="0.01"
                inputmode="decimal"
                required
                [(ngModel)]="amount"
              />
            </ui-field>
            <ui-field label="Odliczone dotąd" suffix="zł" hint="W zeznaniach za lata przed {{ data().year }}">
              <input
                uiInput
                type="number"
                name="deducted"
                min="0"
                step="0.01"
                inputmode="decimal"
                [(ngModel)]="deducted"
              />
            </ui-field>
          </div>
          <ui-actions><button uiButton="secondary" [busy]="form.busy()">Zapisz stratę</button></ui-actions>
        </form>
      }

      <ui-details label="Zasady odliczania">
        <p>
          Stratę odlicza się przez 5 kolejnych lat, najwyżej połowę w jednym roku. Raz można odliczyć do 5 000
          000 zł naraz. Odliczamy od najstarszej i tyle, ile pozwalają zasady i dochód. Strata wpisana ręcznie
          zastępuje policzoną za ten sam rok. Gdy odliczone dotąd przekracza połowę straty, uznajemy, że
          jednorazowe odliczenie już wykorzystano.
        </p>
      </ui-details>
    </ui-card>
  `,
})
export class LossesCard {
  readonly data = input.required<Pit38>();
  readonly changed = output();
  private readonly api = inject(Api);
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly lossYears = computed(() => [1, 2, 3, 4, 5].map((n) => this.data().year - n));
  protected readonly lossYear = linkedSignal(() => this.lossYears()[0]);
  protected readonly amount = signal<number | null>(null);
  protected readonly deducted = signal<number | null>(null);
  protected readonly form = new Submit();

  protected async save() {
    const body = { amount: this.amount(), deducted: this.deducted() ?? 0 };
    if (!(await this.form.run(() => this.api.put(`tax/losses/${this.lossYear()}`, body)))) return;
    this.amount.set(null);
    this.deducted.set(null);
    this.changed.emit();
  }

  protected async remove(year: number) {
    if (await this.form.run(() => this.api.delete(`tax/losses/${year}`))) this.changed.emit();
  }
}

import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { errorText, get } from '../../core/api';
import {
  Button,
  Field,
  Form,
  FormState,
  money,
  MoneyPipe,
  Notice,
  plural,
  Segmented,
  Stat,
  UiInput,
} from '../../ui';
import type { AnnexResult } from './model';

interface Ask {
  cost: number;
  rate: number;
  months: number;
}

/** What signing an annex with a new rate would give. Asks the server, saves nothing. */
@Component({
  selector: 'app-annex-calculator',
  imports: [Button, Field, Form, FormsModule, MoneyPipe, Notice, Segmented, Stat, UiInput],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form [uiForm]="form" (submitted)="count()">
      <div class="controls">
        <ui-field label="Koszt aneksu" suffix="zł" hint="Opłata banku za podpisanie">
          <input
            uiInput
            type="number"
            name="cost"
            min="0"
            step="0.01"
            inputmode="decimal"
            required
            [(ngModel)]="cost"
          />
        </ui-field>
        <ui-field label="Nowa stała stopa" suffix="%" hint="Z oferty banku, razem z marżą">
          <input
            uiInput
            type="number"
            name="rate"
            min="0"
            max="100"
            step="0.01"
            inputmode="decimal"
            required
            [(ngModel)]="rate"
          />
        </ui-field>
        <ui-segmented label="Na jak długo" [options]="periods" [(value)]="months" />
        <button uiButton="secondary">Sprawdź aneks</button>
      </div>
    </form>
    @if (result.error(); as e) {
      <ui-notice kind="error">{{ errorText(e) }}</ui-notice>
    }
    @if (outcome(); as o) {
      <div class="stats" aria-live="polite">
        <ui-stat label="Nowa rata" [note]="o.diff">{{ o.newPayment | money }}</ui-stat>
        <ui-stat label="Koszt wróci">{{ o.back }}</ui-stat>
        <ui-stat label="Wynik w czasie aneksu" [tone]="o.periodGain < 0 ? 'down' : 'up'">{{
          o.periodGain | money: 'sign'
        }}</ui-stat>
        <ui-stat label="Wynik na całym kredycie" [tone]="o.wholeGain < 0 ? 'down' : 'up'">{{
          o.wholeGain | money: 'sign'
        }}</ui-stat>
      </div>
      <ui-notice [kind]="o.kind">{{ o.text }}</ui-notice>
    }
    <p class="meta">
      Nowa stopa obowiązuje od najbliższej raty przez wybrany czas, potem kredyt wraca do obecnego
      oprocentowania albo prognozy. Wynik w czasie aneksu to niższe raty minus koszt; na całym kredycie to
      mniej odsetek minus koszt.
    </p>
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .controls {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      gap: 12px;
    }
    .controls ui-field {
      flex: 1 1 180px;
      max-width: 240px;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 16px 22px;
      padding-top: 16px;
      border-top: 1px solid var(--line);
    }
    @media (max-width: 760px) {
      .controls ui-field {
        max-width: none;
      }
    }
  `,
})
export class AnnexCalculator {
  protected readonly form = new FormState();
  readonly loanId = input.required<number>();

  protected readonly errorText = errorText;
  protected readonly periods = [
    { value: 36, label: '3 lata' },
    { value: 60, label: '5 lat' },
    { value: 84, label: '7 lat' },
  ];
  protected readonly cost = signal<number | null>(null);
  protected readonly rate = signal<number | null>(null);
  protected readonly months = signal(60);

  private readonly ask = signal<Ask | null>(null);
  protected readonly result = get<AnnexResult>(() => {
    const a = this.ask();
    return a ? { url: `loans/${this.loanId()}/annex`, query: { ...a } } : undefined;
  });
  protected readonly outcome = computed(() => {
    const a = this.ask();
    if (!a || !this.result.hasValue()) return null;
    const r = this.result.value();
    if (!r) return null;
    const diff =
      r.monthly > 0
        ? `o ${money(r.monthly)} mniej co miesiąc`
        : r.monthly < 0
          ? `o ${money(-r.monthly)} więcej co miesiąc`
          : 'tyle samo co teraz';
    const back = r.payback === null ? 'nigdy' : `po ${plural(r.payback, 'racie', 'ratach', 'ratach')}`;
    const kind = r.verdict === 'pays' ? 'success' : r.verdict === 'long' ? 'warning' : 'error';
    const text =
      r.verdict === 'pays'
        ? `Koszt aneksu wraca ${back}, zanim skończy się nowa stała stopa.`
        : r.verdict === 'long'
          ? `Koszt wraca dopiero po okresie aneksu; na całym kredycie wychodzi ${money(r.wholeGain)} na plusie.`
          : r.wholeGain === 0
            ? 'Przy tej stopie i tym koszcie aneks niczego nie zmienia.'
            : `Przy tej stopie i tym koszcie aneks się nie opłaca: na całym kredycie wychodzi ${money(-r.wholeGain)} na minusie.`;
    return { ...r, diff, back, kind: kind as 'success' | 'warning' | 'error', text };
  });

  protected count() {
    const [cost, rate] = [this.cost(), this.rate()];
    if (cost === null || rate === null) return;
    this.ask.set({ cost, rate, months: this.months() });
  }
}

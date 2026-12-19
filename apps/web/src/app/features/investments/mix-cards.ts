import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { Auth } from '../../core/auth';
import { Button, Card, type CompareRow, CompareBars, Details, Donut, money, percent } from '../../ui';
import { PlanDialog, NoteDialog } from './mix-dialogs';
import { CLASS_NAMES, type Mix, REGION_NAMES } from './model';

const CURRENCY_NAMES: Record<string, string> = {
  PLN: 'złotych',
  USD: 'dolarach',
  EUR: 'euro',
  GBP: 'funtach',
  CHF: 'frankach',
};
const CURRENCY_ONE: Record<string, string> = { USD: 'dolar', EUR: 'euro', GBP: 'funt', CHF: 'frank' };

const share = (x: number) => percent(x);
const points = (x: number) => percent(x / 100, { sign: true }).replace('%', ' pp');

/** Classes against the plan, then currencies and regions on one scale. */
@Component({
  selector: 'app-mix-cards',
  imports: [Button, Card, CompareBars, Details, Donut, NoteDialog, PlanDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'stack' },
  template: `
    <ui-card heading="Skład portfela" [lead]="classLead()">
      @if (canWrite()) {
        <button uiCardActions uiButton="secondary" [small]="true" type="button" (click)="planning.set(true)">
          {{ mix().plan ? 'Zmień plan' : 'Ustal plan' }}
        </button>
      }
      <div class="parts">
        <ui-donut [slices]="slices()">
          <strong>{{ total() }}</strong>
          <span class="meta">razem</span>
        </ui-donut>
        <ui-compare-bars label="Skład portfela" previousName="plan" [rows]="classes()" [format]="share" />
      </div>
      @if (unknownCash().length) {
        <p class="meta">
          Wolnej gotówki nie liczymy na: {{ unknownCash().join(', ') }}. Historia tego rachunku jest niepełna:
          brak wpłat albo sprzedano więcej, niż kupiono.
        </p>
      }
      <ui-details label="Jak czytać">
        <p>
          Udział to wartość klasy w złotych po dzisiejszym kursie NBP podzielona przez wartość całego portfela
          z wolną gotówką. Udziały zaokrąglamy tak, żeby dawały razem 100%.
        </p>
        <p>
          Pionowa kreska na pasku to plan, a liczba w punktach procentowych (pp) mówi, o ile udział różni się
          od planu. Wolna gotówka to suma wszystkich operacji na rachunku; liczymy ją tylko przy pełnej
          historii.
        </p>
      </ui-details>
    </ui-card>

    <ui-card heading="Waluty i regiony" [lead]="currencyLead()">
      @if (canWrite()) {
        <button uiCardActions uiButton="secondary" [small]="true" type="button" (click)="noting.set(true)">
          Klasy i regiony
        </button>
      }
      <div class="two">
        <section>
          <h3>Waluty</h3>
          <ui-compare-bars label="Waluty" [rows]="currencies()" [format]="share" [max]="max()" />
        </section>
        <section>
          <h3>Regiony</h3>
          <ui-compare-bars label="Regiony" [rows]="regions()" [format]="share" [max]="max()" />
        </section>
      </div>
      @if (unknownRegion().length) {
        <p class="meta">
          Region nieznany: {{ unknownRegion().join(', ') }}. Fundusz nie ma regionu w źródle cen{{
            canWrite() ? '; wpisz go w „Klasy i regiony”.' : '.'
          }}
        </p>
      }
      <p class="meta">Waluty liczymy z gotówką, regiony bez niej. Obie listy mają tę samą skalę.</p>
    </ui-card>

    @if (canWrite()) {
      <app-plan-dialog [current]="mix().plan" [(open)]="planning" (saved)="changed.emit()" />
      <app-note-dialog [mix]="mix()" [(open)]="noting" (saved)="changed.emit()" />
    }
  `,
  styles: `
    .parts {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 24px 40px;
    }
    .parts ui-compare-bars {
      flex: 1 1 280px;
    }
    .parts strong {
      font-size: var(--type-xl);
      letter-spacing: var(--tight);
    }
    .two {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 24px 32px;
    }
    h3 {
      margin: 0 0 12px;
      font-size: var(--type-base);
    }
  `,
})
export class MixCards {
  readonly mix = input.required<Mix>();
  readonly changed = output();
  protected readonly planning = signal(false);
  protected readonly noting = signal(false);
  protected readonly share = share;
  protected readonly canWrite = inject(Auth).canWrite;

  protected readonly classes = computed<CompareRow[]>(() =>
    this.mix().classes.map((c) => ({
      name: CLASS_NAMES[c.key],
      value: c.share,
      previous: c.target === null ? null : c.target / 100,
      note: c.deviation === null ? undefined : points(c.deviation),
    })),
  );
  protected readonly slices = computed(() =>
    this.mix().classes.map((c) => ({ name: CLASS_NAMES[c.key], share: c.share })),
  );
  protected readonly total = computed(() =>
    money(this.mix().total, { digits: 0, currency: this.mix().currency }),
  );
  protected readonly classLead = computed(() => {
    const m = this.mix();
    const total = money(m.total, { digits: 0, currency: m.currency });
    if (!m.plan)
      return this.canWrite() ? `Razem ${total}. Ustal plan, żeby zobaczyć odchylenia.` : `Razem ${total}.`;
    const worst = [...m.classes].sort((a, b) => Math.abs(b.deviation ?? 0) - Math.abs(a.deviation ?? 0))[0];
    return worst && Math.abs(worst.deviation ?? 0) >= 0.1
      ? `Razem ${total}. Najdalej od planu: ${CLASS_NAMES[worst.key].toLowerCase()}, ${points(worst.deviation!)}.`
      : `Razem ${total}. Zgodnie z planem.`;
  });
  protected readonly currencies = computed<CompareRow[]>(() =>
    this.mix().currencies.map((c) => ({ name: c.key, value: c.share, previous: null })),
  );
  protected readonly regions = computed<CompareRow[]>(() =>
    this.mix().regions.map((r) => ({ name: REGION_NAMES[r.key], value: r.share, previous: null })),
  );
  protected readonly max = computed(() => {
    const m = this.mix();
    const top = Math.max(0.01, ...m.currencies.map((c) => c.share), ...m.regions.map((r) => r.share));
    return Math.min(1, Math.ceil(top * 10) / 10);
  });
  protected readonly currencyLead = computed(() => {
    const m = this.mix();
    const foreign = m.currencies.find((c) => c.key !== 'PLN');
    if (!foreign) return 'Cały portfel w złotych.';
    const name = CURRENCY_NAMES[foreign.key] ?? foreign.key;
    const one = CURRENCY_ONE[foreign.key] ?? `kurs ${foreign.key}`;
    return `${share(foreign.share)} portfela w ${name}. Gdy ${one} zmieni się o 1%, portfel zmieni się o ok. ${money(foreign.value / 100, { digits: 0, currency: m.currency })}.`;
  });
  protected readonly unknownCash = computed(() =>
    this.mix()
      .cash.filter((c) => c.amount === null)
      .map((c) => c.name),
  );
  protected readonly unknownRegion = computed(() =>
    this.mix()
      .instruments.filter((i) => i.region === null)
      .map((i) => i.symbol),
  );
}

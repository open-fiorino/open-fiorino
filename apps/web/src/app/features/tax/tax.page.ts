import { ChangeDetectionStrategy, Component, computed, effect, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText, get } from '../../core/api';
import {
  Button,
  Card,
  DayPipe,
  Details,
  Empty,
  Icon,
  MoneyPipe,
  Notice,
  type Option,
  PageHeader,
  plural,
  Segmented,
  Stat,
  Table,
} from '../../ui';
import { LossesCard } from './losses-card';
import { COUNTRIES, defaultYear, type Pit38, type TaxYear } from './model';
import { Pit8cCard } from './pit8c-card';
import { SalesTable } from './sales-table';

@Component({
  selector: 'app-tax-page',
  imports: [
    Button,
    Card,
    DayPipe,
    Details,
    Empty,
    Icon,
    LossesCard,
    MoneyPipe,
    Notice,
    PageHeader,
    Pit8cCard,
    RouterLink,
    SalesTable,
    Segmented,
    Stat,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tax.page.html',
  styleUrl: './tax.page.css',
})
export class TaxPage {
  protected readonly years = get<TaxYear[]>(() => ({ url: 'tax/years' }));
  protected readonly year = signal<number | null>(null);
  protected readonly data = get<Pit38>(() => {
    const y = this.year();
    return y === null ? undefined : { url: `tax/pit38/${y}` };
  });
  protected readonly d = computed(() => (this.data.hasValue() ? this.data.value() : undefined));
  protected readonly options = computed<Option<number>[]>(() =>
    (this.years.value() ?? [])
      .filter((y) => y.supported)
      .map((y) => ({ value: y.year, label: String(y.year) })),
  );
  protected readonly unsupported = computed(() =>
    (this.years.value() ?? []).filter((y) => !y.supported).map((y) => y.year),
  );
  protected readonly errorText = errorText;
  protected readonly countries = COUNTRIES;

  protected readonly lead = computed(() => {
    const d = this.d();
    if (!d) return '';
    return `${plural(d.sales.length, 'sprzedaż', 'sprzedaże', 'sprzedaży')} i ${plural(d.dividends.rows.length, 'dywidenda', 'dywidendy', 'dywidend')} z zagranicy na zwykłych rachunkach. IKE i IKZE tu nie trafiają.`;
  });

  constructor() {
    effect(() => {
      const years = this.years.value();
      if (years && this.year() === null) this.year.set(defaultYear(years));
    });
  }

  protected reload() {
    this.data.reload();
  }

  protected print() {
    window.print();
  }

  protected country(c: string | null) {
    return c ? (this.countries[c] ?? c) : 'nieznany kraj';
  }
}

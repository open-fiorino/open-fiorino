import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText, get } from '../../core/api';
import { Auth } from '../../core/auth';
import { urlState } from '../../core/url-state';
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
  Skeleton,
  Stat,
  Table,
  Stats,
} from '../../ui';
import { LossesCard } from './losses-card';
import { COUNTRIES, defaultYear, type Pit38, type TaxYear } from './model';
import { Pit8cCard } from './pit8c-card';
import type { Relief } from './relief-model';
import { ReliefSection } from './relief-section';
import { SalesTable } from './sales-table';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  selector: 'app-tax-page',
  imports: [
    TranslocoPipe,
    Stats,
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
    ReliefSection,
    RouterLink,
    SalesTable,
    Segmented,
    Skeleton,
    Stat,
    Table,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tax.page.html',
  styleUrl: './tax.page.css',
})
export class TaxPage {
  protected readonly years = get<TaxYear[]>(() => ({ url: 'tax/years' }));
  private readonly view = urlState({ year: '', limits: '' });
  protected readonly year = computed(() => {
    const years = this.years.value();
    if (!years) return null;
    const asked = Number(this.view().year);
    return years.some((y) => y.supported && y.year === asked) ? asked : defaultYear(years);
  });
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
  private readonly thisYear = new Date().getFullYear();
  protected readonly reliefYear = computed(() => Number(this.view().limits) || this.thisYear);
  protected readonly relief = get<Relief>(() => ({ url: `tax/relief/${this.reliefYear()}` }));
  protected readonly r = computed(() => (this.relief.hasValue() ? this.relief.value() : undefined));
  protected readonly reliefOptions = computed<Option<number>[]>(() =>
    (this.r()?.years ?? []).map((y) => ({ value: y, label: String(y) })),
  );
  protected readonly errorText = errorText;
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly countries = COUNTRIES;

  protected readonly lead = computed(() => {
    const d = this.d();
    if (!d) return '';
    return tr('tax.pit38Summary', {
      sales: plural(d.sales.length, 'tax.saleCount'),
      dividends: plural(d.dividends.rows.length, 'tax.dividendCount'),
    });
  });

  protected pick(year: number) {
    this.view.update((v) => ({ ...v, year: String(year) }));
  }

  protected pickRelief(year: number) {
    this.view.update((v) => ({ ...v, limits: year === this.thisYear ? '' : String(year) }));
  }

  protected reload() {
    this.data.reload();
  }

  protected print() {
    window.print();
  }

  protected country(c: string | null) {
    return c ? (this.countries[c] ?? c) : tr('tax.unknownCountry');
  }
}

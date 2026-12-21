import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Failure } from '../../core/failure';
import { get } from '../../core/api';
import { Auth } from '../../core/auth';
import { urlState } from '../../core/url-state';
import {
  sumOf,
  Sort,
  Button,
  Card,
  DayPipe,
  Details,
  Empty,
  MoneyPipe,
  Notice,
  type Option,
  plural,
  Segmented,
  Skeleton,
  Stat,
  Stats,
  SortHead,
  Table,
} from '../../ui';
import { LossesCard } from './losses-card';
import { COUNTRIES, defaultYear, type Pit38, type TaxYear } from './model';
import { Pit8cCard } from './pit8c-card';
import type { Relief } from './relief-model';
import { SalesTable } from './sales-table';
import { TermsList } from './terms-list';
import { tr } from '../../core/i18n';
import { TranslocoPipe } from '@jsverse/transloco';
import { ScreenSettings } from '../settings/screen-settings';
import { Header } from '../../shell/header';
import { HeaderAction } from '../../shell/header-action';

/** PIT-38 of a chosen year: the tax, the fields of the form and every sale behind them. */
@Component({
  selector: 'app-tax-page',
  imports: [
    Failure,
    Header,
    HeaderAction,
    ScreenSettings,
    SortHead,
    TranslocoPipe,
    Stats,
    Button,
    Card,
    DayPipe,
    Details,
    Empty,
    LossesCard,
    MoneyPipe,
    Notice,
    Pit8cCard,
    RouterLink,
    SalesTable,
    Segmented,
    Skeleton,
    Stat,
    Table,
    TermsList,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tax.page.html',
  styleUrl: './tax.page.css',
})
export class TaxPage {
  protected sum(rows: Pit38['dividends']['rows'], key: 'gross' | 'withheld' | 'credit') {
    return sumOf(rows, (r) => r[key]);
  }
  protected readonly dividendSort = new Sort('date');
  protected readonly years = get<TaxYear[]>(() => ({ url: 'tax/years' }));
  private readonly view = urlState({ year: '' });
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
  private readonly relief = get<Relief>(() => {
    const y = this.year();
    return y === null ? undefined : { url: `tax/relief/${y}` };
  });
  /** PIT-8C from the broker and the yearly return; none for a year without rules. */
  protected readonly terms = computed(() =>
    this.relief.hasValue() ? this.relief.value().terms.filter((t) => t.about === 'taxes') : [],
  );
  protected readonly d = computed(() => (this.data.hasValue() ? this.data.value() : undefined));
  protected readonly options = computed<Option<number>[]>(() =>
    (this.years.value() ?? [])
      .filter((y) => y.supported)
      .map((y) => ({ value: y.year, label: String(y.year) })),
  );
  protected readonly unsupported = computed(() =>
    (this.years.value() ?? []).filter((y) => !y.supported).map((y) => y.year),
  );
  protected readonly canImport = inject(Auth).canImport;
  protected readonly countries = COUNTRIES;

  /** Fields with nothing to write wait behind a button; the tax stays also when it is zero. */
  protected readonly everyField = signal(false);
  protected readonly fields = computed(() => {
    const all = this.d()?.fields ?? [];
    return this.everyField() ? all : all.filter((f) => f.amount || f.key === 'total');
  });
  protected readonly emptyFields = computed(() =>
    (this.d()?.fields ?? []).some((f) => !f.amount && f.key !== 'total'),
  );
  protected readonly lead = computed(() => {
    const d = this.d();
    if (!d) return '';
    return tr('tax.pit38Summary', {
      sales: plural(d.sales.length, 'tax.saleCount'),
      dividends: plural(d.dividends.rows.length, 'tax.dividendCount'),
    });
  });

  protected pick(year: number) {
    this.view.set({ year: String(year) });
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

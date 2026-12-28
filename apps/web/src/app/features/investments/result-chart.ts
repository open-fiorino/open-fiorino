import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText, get, latest } from '../../core/api';
import { Auth } from '../../core/auth';
import { urlState } from '../../core/url-state';
import { type TextKey, tr } from '../../core/i18n';
import {
  BigNumber,
  Button,
  Card,
  day,
  DayPipe,
  Details,
  Icon,
  Legend,
  type LegendItem,
  longMonth,
  money,
  MoneyPipe,
  Notice,
  percent,
  PercentPipe,
  Segmented,
  ShareButton,
  short,
  Skeleton,
  Stat,
  Stats,
  TimeChart,
} from '../../ui';
import { BenchmarkDialog } from './mix-dialogs';
import {
  flowOf,
  markerOf,
  type Mode,
  openShareAt,
  profitAt,
  type Range,
  RANGES,
  rangeStart,
  type Series,
} from './model';
import { marketResult, rangeResult, shareOf, timeWeighted } from './returns';
import { SharePortfolio } from './share-results';
import { InvestmentsStore } from './store';
import { TranslocoPipe } from '@jsverse/transloco';

const OVER: Record<Range, TextKey> = {
  '7d': 'investments.over7d',
  '1m': 'investments.over1m',
  '6m': 'investments.over6m',
  ytd: 'investments.overYtd',
  '1y': 'investments.over1y',
  '5y': 'investments.over5y',
  all: 'investments.overAll',
};

const MARKS = {
  buy: tr('investments.buy'),
  sell: tr('investments.sell'),
  in: tr('investments.deposits'),
  out: tr('investments.withdrawals'),
};

/** Profit and loss day by day, or the value against the cost, with every purchase and sale. */
@Component({
  selector: 'app-result-chart',
  imports: [
    TranslocoPipe,
    BenchmarkDialog,
    BigNumber,
    Button,
    Card,
    DayPipe,
    Details,
    Icon,
    Legend,
    MoneyPipe,
    Notice,
    PercentPipe,
    RouterLink,
    Segmented,
    ShareButton,
    SharePortfolio,
    Skeleton,
    Stat,
    Stats,
    TimeChart,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './result-chart.html',
  styles: `
    :host {
      display: block;
      min-width: 0;
    }
    .stale {
      opacity: 0.5;
      transition: opacity 0.2s 0.2s;
    }
    label.check {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      min-height: 40px;
      font-size: var(--type-m);
      cursor: pointer;
    }
    label.check.off {
      color: var(--text-2);
      cursor: default;
    }
    .check input {
      width: 18px;
      height: 18px;
      margin: 0;
      accent-color: var(--action);
    }
  `,
})
export class ResultChart {
  protected readonly store = inject(InvestmentsStore);
  /** One share; without it the whole portfolio. */
  readonly instrument = input<number | null>(null);
  /** Ranges longer than the history would show the same as the whole. */
  protected readonly ranges = computed(() => {
    const first = this.s()?.dates[0];
    const years = first ? (Date.now() - Date.parse(first)) / 31_557_600_000 : 0;
    return RANGES.filter((r) => (r.value !== '5y' || years > 5) && (r.value !== '1y' || years > 1));
  });
  protected readonly views = [
    { value: 'profit' as const, label: tr('investments.viewGain') },
    { value: 'value' as const, label: tr('investments.viewValue') },
  ];
  protected readonly units = computed(() => [
    {
      value: 'pln' as const,
      label: this.currency() === 'PLN' ? tr('investments.currencyPln') : this.currency(),
    },
    { value: 'pct' as const, label: '%' },
  ]);
  protected readonly errorText = errorText;
  protected readonly canWrite = inject(Auth).canWrite;
  protected readonly canImport = inject(Auth).canImport;

  private readonly url = urlState({ view: 'profit', range: 'all', from: '', to: '' });
  protected readonly view = computed(() => (this.url().view === 'value' ? 'value' : 'profit'));
  protected readonly unit = signal<'pln' | 'pct'>('pln');
  protected readonly range = computed(() => RANGES.find((r) => r.value === this.url().range)?.value ?? 'all');
  /** A stretch picked from the list of periods; wins over `range` until the range changes. */
  protected readonly zoom = computed(() => {
    const { from, to } = this.url();
    return from && to ? { from, to } : null;
  });
  /** Less used choices stay folded, so the chart comes with two switches. */
  protected readonly tuning = signal(false);
  protected readonly withClosed = signal(true);
  /** Off at first: the second line makes the result harder to read. */
  protected readonly withMarket = signal(false);
  protected readonly marketAllowed = computed(
    () => !!this.marketRun() && this.view() === 'profit' && this.mode() === 'total',
  );
  protected readonly mode = computed<Mode>(() => (this.withClosed() ? 'total' : 'open'));
  protected readonly real = signal(false);
  protected readonly realOn = computed(() => this.real() && !!this.store.p()?.inflation);
  protected readonly realAllowed = computed(() => !!this.store.p()?.inflation && this.currency() === 'PLN');
  protected readonly longMonth = longMonth;
  protected readonly money = money;

  protected readonly choosing = signal(false);
  protected readonly sharing = signal(false);

  protected readonly series = get<Series>(() => {
    this.store.version();
    return {
      url: 'investments/series',
      query: {
        account: this.store.account(),
        type: this.store.type(),
        instrument: this.instrument(),
        real: this.realOn() ? 1 : null,
        money: this.store.money(),
      },
    };
  });

  protected readonly s = latest(this.series);

  protected readonly currency = computed(() => this.s()?.currency ?? 'PLN');
  protected readonly picked = computed(() =>
    this.store.p()?.holdings.find((h) => h.instrumentId === this.instrument()),
  );
  protected readonly lastDay = computed(() => {
    const h = this.picked();
    if (h) {
      const { day, dayPct, currency } = h.shown;
      return h.day && day !== null ? { date: h.day.date, change: day, pct: dayPct, currency } : null;
    }
    const day = this.instrument() === null ? this.store.p()?.totals?.day : null;
    return day ? { ...day, currency: this.store.unit() } : null;
  });
  /** What came from the price and what from the exchange rate; nothing to split in the share's own currency. */
  protected readonly parts = computed(() =>
    this.store.money() === 'original' ? null : this.picked()?.quote,
  );
  protected readonly yearly = computed(() =>
    this.instrument() === null && !this.s()?.real && this.currency() === this.store.unit()
      ? this.store.p()?.totals?.yearly
      : null,
  );

  private readonly window = computed(() => {
    const dates = this.s()?.dates ?? [];
    const z = this.zoom();
    if (!z) return [rangeStart(dates, this.range()), dates.length];
    const a = dates.findIndex((d) => d >= z.from);
    const b = dates.findIndex((d) => d > z.to);
    // A little of what was before and after, so the crossing of zero is visible.
    const pad = Math.max(3, Math.round(((b < 0 ? dates.length : b) - a) * 0.05));
    return [Math.max(0, a - pad), b < 0 ? dates.length : Math.min(dates.length, b + pad)];
  });
  private readonly cut = <T>(list: T[]) => list.slice(this.window()[0], this.window()[1]);

  protected readonly dates = computed(() => this.cut(this.s()?.dates ?? []));
  /** The stretch the title, the line and the percentage are about; a period from the list keeps the whole. */
  private readonly run = computed(() => {
    const s = this.s();
    if (!s?.dates.length) return null;
    const from = this.zoom() ? 0 : this.window()[0]!;
    return { s, from, ...rangeResult(s, from) };
  });
  /** The card covers the range of the chart. */
  protected readonly shareSince = computed(() => {
    const run = this.run();
    return run?.from ? run.s.dates[run.from] : undefined;
  });
  protected readonly profit = computed(() => {
    const run = this.run();
    if (!run) return [];
    const { s, from, gain, capital } = run;
    const pct = this.unit() === 'pct';
    const line =
      this.mode() === 'total'
        ? gain.map((x, i) => (pct ? shareOf(x, capital[i]!) : x))
        : s.dates.slice(from).map((_, i) => (pct ? openShareAt(s, i + from) : profitAt(s, i + from, 'open')));
    return line.slice(this.window()[0]! - from, this.window()[1]! - from);
  });
  protected readonly values = computed(() => {
    const s = this.s();
    if (!s) return [];
    return this.cut(this.withPaid() ? s.value.map((x, i) => x + s.cash![i]!) : s.value);
  });
  private readonly marketRun = computed(() => {
    const run = this.run();
    return run && marketResult(run.s, run.from);
  });
  /** The market line, only where it compares like with like: the whole result in zloty. */
  protected readonly market = computed(() => {
    const run = this.run();
    const market = this.marketRun();
    if (!run || !market || !this.withMarket() || this.view() !== 'profit' || this.mode() !== 'total')
      return null;
    const pct = this.unit() === 'pct';
    return market.gain
      .map((x, i) => (pct ? shareOf(x, run.capital[i]!) : x))
      .slice(this.window()[0]! - run.from, this.window()[1]! - run.from);
  });
  /** What the market line is, while it shows, or why there is none yet. */
  protected readonly marketNote = computed(() => {
    const m = this.withMarket() ? this.s()?.market : null;
    return m
      ? this.market()
        ? { ...m, shown: true }
        : this.marketRun()
          ? null
          : { ...m, shown: false }
      : null;
  });
  /** Beside the market line: both by the method that payments do not move. */
  protected readonly compared = computed(() => {
    const run = this.run();
    const market = this.marketRun();
    if (!run || !market || !this.market()) return null;
    return {
      symbol: run.s.market!.symbol,
      own: timeWeighted(run.s, run.from),
      rate: market.rate,
      diff: run.gain.at(-1)! - market.gain.at(-1)!,
    };
  });
  /** With the history of deposits the value stands with the cash, against what was paid in. */
  protected readonly withPaid = computed(
    () => this.view() === 'value' && this.instrument() === null && !!this.s()?.paid,
  );
  /** The accounts that keep it from showing, unless there is nothing to show. */
  protected readonly unpaid = computed(() =>
    this.view() === 'value' && this.instrument() === null ? (this.s()?.unpaid ?? []) : [],
  );
  protected readonly costs = computed(() =>
    this.cut((this.withPaid() ? this.s()!.paid : this.s()?.cost) ?? []),
  );
  protected readonly markers = computed(() =>
    this.withPaid()
      ? this.s()!.flows.map((f) => flowOf(f, this.currency()))
      : (this.s()?.trades ?? []).map((t) => markerOf(t, this.instrument() === null, this.currency())),
  );

  protected readonly shortAxis = short;
  protected readonly legend = computed<LegendItem[]>(() => {
    const kinds = new Set(this.markers().map((m) => m.kind));
    return [
      ...(this.view() === 'value'
        ? [
            {
              kind: 'line' as const,
              label: this.withPaid() ? tr('investments.valueWithCash') : tr('investments.sharesValue'),
            },
            {
              kind: 'dash' as const,
              label: this.withPaid()
                ? tr('investments.paidIn')
                : this.s()?.real
                  ? tr('investments.costReal')
                  : tr('investments.costPlain'),
            },
          ]
        : []),
      ...(this.market()
        ? [
            {
              kind: 'dash' as const,
              label: tr('investments.marketLegend', { symbol: this.s()!.market!.symbol }),
            },
          ]
        : []),
      ...(['buy', 'sell', 'in', 'out'] as const)
        .filter((k) => kinds.has(k))
        .map((kind) => ({ kind, label: MARKS[kind] })),
    ];
  });
  protected readonly plain = computed(() => {
    const currency = this.currency();
    return (x: number) => money(x, { digits: 0, currency });
  });
  protected readonly format = computed(() => {
    const currency = this.currency();
    return this.unit() === 'pct'
      ? (x: number) => percent(x, { sign: true })
      : (x: number) => money(x, { digits: 0, sign: true, currency });
  });
  protected readonly axis = computed(() =>
    this.unit() === 'pct' ? (x: number) => percent(x, { digits: 0 }) : undefined,
  );
  protected readonly extra = computed(() => {
    const s = this.s();
    const from = this.window()[0];
    if (!s) return null;
    const currency = s.currency;
    return (i: number) => {
      const k = i + from;
      if (this.view() === 'value') {
        const p = this.withPaid() ? s.value[k]! + s.cash![k]! - s.paid![k]! : profitAt(s, k, 'open');
        return [
          {
            label: p < 0 ? tr('investments.lossWord') : tr('investments.gainWord'),
            value: money(p, { digits: 0, sign: true, currency }),
            tone: p,
          },
        ];
      }
      return [
        { label: tr('investments.sharesValue'), value: money(s.value[k], { digits: 0, currency }) },
        {
          label: s.real ? tr('investments.costReal') : tr('investments.costPlain'),
          value: money(s.cost[k], { digits: 0, currency }),
        },
        ...this.rest(s, k),
      ];
    };
  });

  /** What makes the result of a day differ from value less cost, so the numbers of the readout add up. */
  private rest(s: Series, k: number) {
    const row = (label: string, x: number) => ({
      label,
      value: money(x, { digits: 0, sign: true, currency: s.currency }),
      tone: x,
    });
    if (this.mode() !== 'total') return [];
    const closed = s.realized[k]! + s.income[k]!;
    return [
      ...(Math.abs(closed) >= 0.5 ? [row(tr('investments.fromSoldAndIncome'), closed)] : []),
      // Within a shorter range the line starts at zero, so the whole result stands beside it.
      ...(this.run()?.from ? [row(tr('investments.sinceStart'), profitAt(s, k, 'total'))] : []),
    ];
  }

  protected readonly now = computed(() => {
    const run = this.run();
    if (!run) return null;
    const { s, from } = run;
    const i = s.dates.length - 1;
    const total = this.mode() === 'total';
    const z = this.zoom();
    if (z && total) {
      const start = Math.max(0, s.dates.findIndex((d) => d >= z.from) - 1);
      const after = s.dates.findIndex((d) => d > z.to);
      const part = rangeResult(s, start, after < 0 ? s.dates.length : after);
      return {
        ...this.state(s, i),
        gain: part.gain.at(-1)!,
        share: shareOf(part.gain.at(-1)!, part.capital.at(-1)!),
        capital: part.capital.at(-1)!,
        since: z.from,
        until: z.to,
        whole: false,
      };
    }
    return {
      gain: total ? run.gain.at(-1)! : profitAt(s, i, 'open'),
      share: total ? shareOf(run.gain.at(-1)!, run.capital.at(-1)!) : openShareAt(s, i),
      capital: total ? run.capital.at(-1)! : s.cost[i]!,
      since: total ? s.dates[from]! : s.dates[0]!,
      until: null,
      whole: from === 0 || !total,
      ...this.state(s, i),
    };
  });
  private state = (s: Series, i: number) => ({
    value: s.value[i]!,
    cost: s.cost[i]!,
    open: s.value[i]! - s.cost[i]!,
    realized: s.realized[i]!,
    income: s.income[i]!,
  });
  protected readonly head = computed(() => {
    const n = this.now();
    if (!n) return null;
    const currency = this.currency();
    const zero = Math.abs(n.gain) < 0.5;
    const over = tr(
      this.mode() !== 'total'
        ? 'investments.overHeld'
        : this.zoom()
          ? 'investments.overPicked'
          : OVER[this.range()],
    );
    const label = tr(
      zero ? 'investments.headZero' : n.gain > 0 ? 'investments.headGain' : 'investments.headLoss',
      {
        over,
      },
    );
    const base = this.mode() === 'total' ? tr('investments.ownMoney') : tr('investments.costOfHeld');
    return {
      label: this.s()?.real ? tr('investments.signAfterInflation', { sign: label }) : label,
      amount: money(zero ? 0 : n.gain, { digits: 0, sign: true, currency }),
      pill:
        n.capital > 0.005
          ? {
              kind:
                zero || Math.abs(n.share) < 0.0005
                  ? ('neutral' as const)
                  : n.gain > 0
                    ? ('ok' as const)
                    : ('err' as const),
              label: percent(zero ? 0 : n.share, { sign: true }),
            }
          : null,
      note: tr('investments.gainBase', {
        capital: this.plain()(n.capital),
        base,
        since: day(n.since),
        more: n.until ? tr('investments.untilDay', { until: day(n.until) }) : '',
      }),
    };
  });
  protected go(change: Partial<ReturnType<typeof this.url>>) {
    this.url.update((u) => ({ ...u, ...change }));
  }
  protected unzoom() {
    this.go({ from: '', to: '' });
  }
}

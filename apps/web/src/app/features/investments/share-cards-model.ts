import { tr } from '../../core/i18n';
import {
  type CardBars,
  type CardChart,
  type CardFrame,
  money,
  monthName,
  monthsOf,
  percent,
  quantity,
  span,
  valueAt,
} from '../../ui';
import { ticker } from './model';
import { monthsBetween } from './share-mix-model';

/** How the portfolio went, as the server gives it for a picture; `amounts` only when asked for. */
export interface PortfolioCardData {
  covers: 'own' | 'shared' | 'all';
  more: boolean;
  /** Day of the first operation and of the start of the stretch. */
  since: string | null;
  from: string | null;
  dates: string[];
  /** Time-weighted return of the stretch and day by day. */
  rate: number | null;
  line: number[];
  best: { month: string; rate: number } | null;
  /** `rate` and `line` are null while the fund has no quote at the start. */
  market: { symbol: string; name: string; rate: number | null; line: number[] | null } | null;
  amounts: {
    currency: string;
    result: number;
    gain: number[];
    market: { result: number; gain: number[] } | null;
  } | null;
}

/** One purchase as the server gives it for a picture; `amounts` only when asked for. */
export interface PurchaseCardData {
  name: string;
  symbol: string;
  date: string;
  /** Day of the last sale, once nothing of the purchase is left. */
  end: string | null;
  priceDate: string;
  currency: string;
  paid: number;
  price: number;
  change: number | null;
  prices: { date: string; close: number }[];
  amounts: { quantity: number; value: number; result: number; resultPct: number | null } | null;
}

/** What a card says and draws. */
export interface CardView {
  frame: CardFrame;
  chart: CardChart;
  alt: string;
  /** The number while a film draws the chart up to `progress`. */
  count: (progress: number) => string;
}

/** `3 lutego 2025`: a day in words, the same for every reader of a post. */
export const dayInWords = (iso: string) =>
  `${Number(iso.slice(8, 10))} ${monthsOf()[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** `marca 2024` */
const monthInWords = (iso: string) => `${monthsOf()[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

const rate = (x: number) => percent(x, { sign: true });
const whole = (x: number, currency: string) => money(x, { digits: 0, sign: true, currency });
/** Axis labels: whole percents, or amounts without the currency. */
const percentAxis = (x: number) => percent(x, { digits: 0, sign: true });
const amountAxis = (x: number) => money(x, { digits: 0, sign: true }).replace(/\s\S+$/, '');

/** The portfolio card; null when there is nothing to show. `market`: with the line and result of the fund. */
export function portfolioView(
  data: PortfolioCardData,
  { market, today }: { market: boolean; today: string },
): CardView | null {
  if (!data.dates.length || data.rate === null || !data.from) return null;
  const a = data.amounts;
  const fund = market && data.market?.rate != null && data.market.line ? data.market : null;
  const whole0 = data.from === data.since;
  const facts: [string, string][] = [];
  if (data.since) facts.push([tr('investments.shareInvesting'), span(monthsBetween(data.since, today))]);
  if (fund)
    facts.push([
      tr('investments.shareMarketMeanwhile'),
      a?.market ? whole(a.market.result, a.currency) : rate(fund.rate!),
    ]);
  else if (data.best)
    facts.push([tr('investments.shareBestMonth'), `${monthName(data.best.month)} ${rate(data.best.rate)}`]);
  const mine = tr('investments.sharePortfolioTitle');
  const fundName = fund && tr('investments.shareMarketFund', { symbol: ticker(fund.symbol) });
  const other = fund && (a ? a.market?.gain : fund.line);
  const values = a ? a.gain : data.line;
  const lines = [
    { values, main: true, label: fund ? mine : undefined },
    ...(other ? [{ values: other, label: fundName! }] : []),
  ];
  const number = a ? whole(a.result, a.currency) : rate(data.rate);
  const count = (p: number) => {
    if (p >= 1) return number;
    const v = valueAt(values, (values.length - 1) * p);
    return a ? whole(v, a.currency) : rate(v);
  };
  return {
    frame: {
      title: mine,
      lead: a
        ? tr(whole0 ? 'investments.shareResultSinceStart' : 'investments.shareResultInRange')
        : tr(whole0 ? 'investments.shareReturnSinceStart' : 'investments.shareReturnInRange'),
      number,
      note: tr('investments.shareFrom', { from: monthInWords(data.from) }),
      facts,
    },
    chart: { dates: data.dates, lines, axis: a ? amountAxis : percentAxis },
    alt: tr('investments.sharePortfolioAlt', { number, from: monthInWords(data.from) }),
    count,
  };
}

/** Points of the price around the purchase: the price paid on its day and the last price at the end. */
export function purchasePoints(data: PurchaseCardData) {
  const end = data.end ?? data.priceDate;
  const points = data.prices.filter((p) => p.date !== data.date && p.date < end);
  points.push({ date: data.date, close: data.paid });
  if (end > data.date) points.push({ date: end, close: data.price });
  points.sort((x, y) => x.date.localeCompare(y.date));
  return { points, bought: points.findIndex((p) => p.date === data.date) };
}

/** The purchase card. */
export function purchaseView(data: PurchaseCardData): CardView {
  const a = data.amounts;
  const sold = data.end !== null;
  const { points, bought } = purchasePoints(data);
  const price = (x: number) => money(x, { currency: data.currency });
  const number = a ? whole(a.result, data.currency) : rate(data.change ?? 0);
  const values = points.map((p) => (data.paid > 0 ? p.close / data.paid - 1 : 0));
  const from = dayInWords(data.date);
  const note = sold
    ? tr('investments.shareFromTo', { from, to: dayInWords(data.end!) })
    : tr('investments.shareFrom', { from });
  const facts: [string, string][] = a
    ? [
        [
          tr('investments.shareBought'),
          tr('investments.shareBoughtAt', {
            quantity: quantity(a.quantity),
            price: price(data.paid),
          }),
        ],
        sold
          ? [tr('investments.shareSalePrice'), price(data.price)]
          : [tr('investments.worthToday'), money(a.value, { digits: 0, currency: data.currency })],
      ]
    : [
        [tr('investments.sharePricePaid'), price(data.paid)],
        [sold ? tr('investments.shareSalePrice') : tr('investments.sharePriceToday'), price(data.price)],
      ];
  return {
    frame: {
      title: data.name,
      lead: a ? tr('investments.shareResultOfBuy') : tr('investments.sharePriceChange'),
      number,
      note,
      facts,
    },
    chart: {
      dates: points.map((p) => p.date),
      lines: [{ values, main: true }],
      axis: percentAxis,
      before: bought,
      mark: { index: bought, label: tr('investments.shareBuy') },
    },
    alt: tr('investments.sharePurchaseAlt', { name: data.name, number, note }),
    count: (p) => {
      if (p >= 1) return number;
      if (a) return whole(a.result * p, data.currency);
      return rate(valueAt(values, bought + (values.length - 1 - bought) * p));
    },
  };
}

/** One year of the portfolio as the server gives it for a picture; `amounts` only when asked for. */
export interface YearCardData {
  covers: 'own' | 'shared' | 'all';
  more: boolean;
  year: string;
  /** First and last day of the year in the history. */
  from: string | null;
  to: string | null;
  /** Time-weighted return of the year and of each month it has. */
  rate: number | null;
  months: { month: string; rate: number }[];
  /** Months with a purchase. */
  bought: number;
  /** The change of the result in the year and in each month, as on the results page. */
  amounts: { currency: string; result: number; months: number[] } | null;
}

/** What the year card says and draws. */
export interface YearView {
  frame: CardFrame;
  bars: CardBars;
  alt: string;
  /** The number while a film raises the bars up to `progress`. */
  count: (progress: number) => string;
}

/** The year card; null when the year has no month on the covered accounts. */
export function yearView(data: YearCardData, today: string): YearView | null {
  if (!data.months.length || data.rate === null || !data.from || !data.to) return null;
  const a = data.amounts;
  const values = data.months.map((m, i) => (a ? a.months[i]! : m.rate));
  const shown = (v: number) => (a ? whole(v, a.currency) : rate(v));
  const bars: (number | null)[] = Array.from({ length: 12 }, () => null);
  data.months.forEach((m, i) => (bars[Number(m.month.slice(5, 7)) - 1] = values[i]!));
  const best = values.indexOf(Math.max(...values));
  const going = data.year === today.slice(0, 4);
  const from = monthsOf()[Number(data.from.slice(5, 7)) - 1]!;
  const to = going
    ? dayInWords(data.to).replace(/ \d{4}$/, '')
    : monthsOf()[Number(data.to.slice(5, 7)) - 1]!;
  const note = tr('investments.shareFromTo', { from, to });
  const number = a ? whole(a.result, a.currency) : rate(data.rate);
  const title = tr('investments.shareYearTitle', { year: data.year });
  return {
    frame: {
      title,
      lead: a ? tr('investments.shareYearResult') : tr('investments.shareYearReturn'),
      number,
      note,
      facts: [
        [tr('investments.shareBestMonth'), `${monthName(data.months[best]!.month)} ${shown(values[best]!)}`],
        [
          tr('investments.shareMonthsBought'),
          tr('investments.shareMonthsOf', { count: data.bought, of: data.months.length }),
        ],
      ],
    },
    bars: { values: bars },
    alt: tr('investments.shareYearAlt', { title, number, note }),
    count: (p) => (p >= 1 ? number : a ? whole(a.result * p, a.currency) : rate(data.rate! * p)),
  };
}

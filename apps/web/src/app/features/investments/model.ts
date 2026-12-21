import type { ChartMarker, IconName, Option } from '../../ui';
import { money, percent, plural, quantity, span } from '../../ui';
import { tr } from '../../core/i18n';

export type Wrapper = 'regular' | 'ike' | 'ikze' | 'oki' | 'ppk';
export const WRAPPERS: Option<Wrapper>[] = [
  { value: 'regular', label: tr('investments.accountRegular') },
  { value: 'ike', label: 'IKE' },
  { value: 'ikze', label: 'IKZE' },
  { value: 'oki', label: 'OKI' },
  { value: 'ppk', label: 'PPK' },
];
export const wrapperLabel = (w: Wrapper) => WRAPPERS.find((x) => x.value === w)?.label ?? w;

/** From `investments/brokers`, the one list of brokers. */
export interface Broker {
  id: string;
  name: string;
  types: Wrapper[];
}

export interface Account {
  id: number;
  name: string;
  number: string;
  currency: string;
  wrapper: Wrapper;
  broker: string;
  brokerName: string | null;
  brokerLabel: string;
  /** False: nobody picked the kind, the app took it for a regular one. */
  kindConfirmed: boolean;
  canChange: boolean;
  value: number;
  /** Known only by values stated on some days (e.g. PPK): the change since the first one, contributions included. */
  stated: { date: string; since: string; change: number } | null;
}

/** Where prices of shares come from on this server; `off`: people type them in. */
export interface PriceSource {
  source: 'off' | 'yahoo' | 'eodhd';
  name: string;
}

export interface Holding {
  instrumentId: number;
  symbol: string;
  name: string;
  currency: string | null;
  /** Treasury bond held since one day of purchase; null for anything else. */
  bond: {
    series: string;
    label: string;
    purchase: string;
    maturity: string;
    period: number;
    periods: number;
    /** Months in one period. */
    every: 1 | 3 | 12;
    /** Percent a year in the current period; null while its interest table is not known. */
    rate: number | null;
    matured: boolean;
    /** Early redemption of one bond today, after the fee; null when it cannot be asked for now. */
    early: { price: number; fee: number } | null;
  } | null;
  priceSymbol: string | null;
  /** `plan`: the plan of the key does not cover it; `waiting`: for a limit to renew; `off`: no source on this server. */
  priceStatus: 'pending' | 'ok' | 'missing' | 'error' | 'plan' | 'waiting' | 'off';
  quantity: number;
  avgCost: number | null;
  price: number;
  priceDate: string;
  priceSource: 'market' | 'typed' | 'traded';
  /** Whose quote it is, by name; null for a typed price and one of a trade. */
  quotedBy: string | null;
  stale: boolean;
  /** Held on an account the member may change, so its price source may be changed too. */
  canChange: boolean;
  cost: number;
  value: number;
  share: number;
  profit: number;
  profitPct: number | null;
  realized: number;
  income: number;
  total: number;
  /** null without two fresh quotes to compare. */
  day: DayChange | null;
  /** The numbers of its row, all in one currency. */
  shown: {
    currency: string;
    avgCost: number | null;
    price: number;
    value: number;
    profit: number;
    profitPct: number | null;
    total: number;
    day: number | null;
    dayPct: number | null;
  };
  /** In the major unit of the quote currency; null while the currency is not known. */
  quote: {
    currency: string;
    avgCost: number | null;
    price: number;
    value: number;
    profit: number;
    /** Parts of the PLN profit, only for shares quoted in another currency. */
    fromPrice: number | null;
    fromFx: number | null;
  } | null;
}

/** `original`: each share in the currency it is quoted in, sums in zloty. */
export type Money = 'original' | 'PLN' | 'USD' | 'EUR';
export const MONEY: { value: Money; label: string }[] = [
  { value: 'original', label: tr('investments.moneyOriginal') },
  { value: 'PLN', label: 'PLN' },
  { value: 'USD', label: 'USD' },
  { value: 'EUR', label: 'EUR' },
];

/** What the last session with a quote changed. */
export interface DayChange {
  date: string;
  change: number;
  pct: number | null;
}

/** One finished sale, in the currency the reader picked. */
export interface Sale {
  id: number;
  instrumentId: number;
  symbol: string;
  name: string;
  account: string;
  date: string;
  /** Days of the first and the last purchase of the sold shares. */
  boughtFrom: string;
  boughtTo: string;
  quantity: number;
  cost: number;
  amount: number;
  result: number;
  resultPct: number | null;
  currency: string;
}

export interface Sales {
  years: number[];
  items: Sale[];
  totals: { currency: string; cost: number; amount: number; result: number };
}

export interface Portfolio {
  prices: PriceSource;
  /** Of the totals, the accounts and everything outside `shown` and `quote`. */
  currency: string;
  accounts: Account[];
  holdings: Holding[];
  totals?: {
    value: number;
    cost: number;
    open: number;
    realized: number;
    income: number;
    total: number;
    bought: number;
    /** The most own money in the portfolio at once and the result against it. */
    own: number;
    share: number | null;
    yearly: number | null;
    interest: number;
    cfd: number;
    since: string;
    day: DayChange | null;
  };
  incomplete: string[];
  syncing: boolean;
  /** Price index for the result after inflation; null while there is none. */
  inflation: { lastMonth: string } | null;
}

export interface Trade {
  date: string;
  type: 'buy' | 'sell';
  /** Bonds paid back by the issuer. */
  redemption?: boolean;
  symbol: string;
  quantity: number;
  amount: number;
  result: number | null;
}

export interface Period {
  from: string;
  to: string;
  sign: 1 | -1;
  peak: number;
  peakDate: string;
  end: number;
  buys: number;
  buysAmount: number;
  sells: number;
}

export type Mode = 'total' | 'open';

export interface Series {
  /** Cost, sales and dividends are in the money of each day. */
  real: boolean;
  /** Currency of every amount below. */
  currency: string;
  dates: string[];
  value: number[];
  cost: number[];
  realized: number[];
  income: number[];
  bought: number[];
  /** The part of value and cost of accounts known only by a stated value (e.g. PPK). */
  stated: number[];
  /** Free cash and own money paid in so far; null when some account does not say what was paid in. */
  cash: number[] | null;
  paid: number[] | null;
  /** Deposits, and withdrawals below zero; moves between own accounts are left out. */
  flows: { date: string; amount: number }[];
  /** Names of the accounts without a single deposit in their history. */
  unpaid: string[];
  /** Price level of each day; null without inflation. */
  level: number[] | null;
  trades: Trade[];
  periods: Record<Mode, Period[]>;
  /** Shares without quotes for a part of the time: their value then is an estimate between trades. */
  estimated: string[];
  /** The same purchases in the market fund; null where it does not apply (after inflation, other currency). */
  market: { symbol: string; name: string; values: number[] | null; index: (number | null)[] | null } | null;
}

export type AssetClass = 'stock' | 'fund' | 'bond' | 'cash';
export type Region = 'pl' | 'us' | 'eu' | 'em' | 'world' | 'other';

type Bond = NonNullable<Holding['bond']>;
/** `6,80% w roku 3 z 10`; a bond of one period only has its rate. */
export function bondRate(b: Pick<Bond, 'rate' | 'period' | 'periods' | 'every'>): string {
  const said = { rate: percent((b.rate ?? 0) / 100, { digits: 2 }), period: b.period, periods: b.periods };
  if (b.every === 3) return tr('investments.bondOnce', said);
  return b.every === 1 ? tr('investments.bondMonth', said) : tr('investments.bondYear', said);
}
/** The period counted without interest, because its table is not known. */
export function bondGap(b: Pick<Bond, 'period' | 'every'>): string {
  if (b.every === 3) return tr('investments.noInterestTableOnce');
  return b.every === 1
    ? tr('investments.noInterestTableMonth', { period: b.period })
    : tr('investments.yearWithoutInterest', { period: b.period });
}
/** What one bond would give today if redeemed early; empty when that cannot be asked for now. */
export function bondEarly({ early }: Pick<Bond, 'early'>): string {
  if (!early) return '';
  return early.fee
    ? tr('investments.earlyRedemption', { price: money(early.price), fee: money(early.fee) })
    : tr('investments.earlyRedemptionFree', { price: money(early.price) });
}

export const CLASS_NAMES: Record<AssetClass, string> = {
  stock: tr('investments.classStock'),
  fund: tr('investments.classFund'),
  bond: tr('investments.classBond'),
  cash: tr('investments.classCash'),
};
export const CLASS_ICONS: Record<AssetClass, IconName> = {
  stock: 'shares',
  fund: 'fund',
  bond: 'bonds',
  cash: 'cash',
};
export const REGION_NAMES: Record<Region | 'unknown', string> = {
  pl: tr('investments.regionPoland'),
  us: tr('common.countryUs'),
  eu: tr('investments.regionDeveloped'),
  em: tr('investments.regionEmerging'),
  world: tr('investments.regionWorld'),
  other: tr('investments.regionOther'),
  unknown: tr('investments.regionUnknown'),
};

export interface MixInstrument {
  instrumentId: number;
  symbol: string;
  name: string;
  value: number;
  assetClass: Exclude<AssetClass, 'cash'>;
  region: Region | null;
  currency: string;
  /** What the household typed in; null: taken from the source. */
  noted: { assetClass: Exclude<AssetClass, 'cash'> | null; region: Region | null };
}

export interface Mix {
  currency: string;
  total: number;
  plan: Record<AssetClass, number> | null;
  classes: {
    key: AssetClass;
    value: number;
    share: number;
    target: number | null;
    deviation: number | null;
  }[];
  currencies: { key: string; value: number; share: number }[];
  regions: { key: Region | 'unknown'; value: number; share: number }[];
  /** Free cash per account; null while the history of the account is not complete. */
  cash: { accountId: number; name: string; currency: string; amount: number | null; value: number | null }[];
  instruments: MixInstrument[];
  benchmark: { symbol: string; name: string; picked: boolean } | null;
}

/** Dividends and interest of one year, month by month. */
export interface IncomeYear {
  currency: string;
  year: number;
  years: number[];
  months: { dividend: number; interest: number; tax: number }[];
  dividend: number;
  interest: number;
  gross: number;
  tax: number;
  net: number;
}

export type PayoutKind = 'dividend' | 'interest';

export interface Payout {
  /** Below zero: interest of treasury bonds counted by the app, with no operation to open. */
  id: number;
  kind: PayoutKind;
  date: string;
  /** Null for interest on free cash. */
  symbol: string | null;
  name: string | null;
  account: string;
  currency: string;
  /** In `currency`: the picked one, or the account's. */
  gross: number;
  tax: number;
  /** Tax as a part of the amount before tax. */
  rate: number;
}

export interface CostLine {
  id: number;
  name: string;
  cost: number;
  /** Money of purchases and sales, and how many there were. */
  turnover: number;
  trades: number;
  /** Cost as a part of turnover; null without a trade. */
  share: number | null;
}

/** Fees of the brokerage accounts in one year, or since the start. */
export interface Costs extends Omit<CostLine, 'id' | 'name'> {
  currency: string;
  year: number | null;
  years: number[];
  /** `2026-03` within a year, `2026` over all of them. */
  bars: { key: string; commission: number; other: number }[];
  commission: number;
  other: number;
  /** Paid by the holder, e.g. for a debt on the account. */
  interest: number;
  tax: number;
  accounts: CostLine[];
  instruments: (CostLine & { symbol: string })[];
}

export const profitAt = (s: Series, i: number, mode: Mode) =>
  s.value[i] - s.cost[i] + (mode === 'total' ? s.realized[i] + s.income[i] : 0);

/** Profit of what is still held against its cost. */
export const openShareAt = (s: Series, i: number) => (s.cost[i] > 0 ? profitAt(s, i, 'open') / s.cost[i] : 0);

export type Range = '7d' | '1m' | '6m' | 'ytd' | '1y' | '5y' | 'all';
export const RANGES: Option<Range>[] = [
  { value: '7d', label: tr('investments.range7d') },
  { value: '1m', label: tr('investments.range1m') },
  { value: '6m', label: tr('investments.range6m') },
  { value: 'ytd', label: tr('investments.rangeYear') },
  { value: '1y', label: tr('common.year') },
  { value: '5y', label: tr('investments.range5y') },
  { value: 'all', label: tr('investments.rangeAll') },
];

/** First index of the series that belongs to the range. */
export function rangeStart(dates: string[], range: Range): number {
  const last = dates[dates.length - 1];
  if (!last || range === 'all') return 0;
  const d = new Date(`${last}T00:00:00Z`);
  if (range === '7d') d.setUTCDate(d.getUTCDate() - 7);
  else {
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() - { ytd: 0, '1m': 1, '6m': 6, '1y': 12, '5y': 60 }[range];
    const day = range === 'ytd' ? 0 : Math.min(d.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
    d.setTime(Date.UTC(y, range === 'ytd' ? 0 : m, day));
  }
  const from = d.toISOString().slice(0, 10);
  return dates.findIndex((x) => x >= from);
}

export function markerOf(t: Trade, withSymbol: boolean, currency = 'PLN'): ChartMarker {
  const what = tr('investments.sharesFor', {
    quantity: quantity(t.quantity),
    more: withSymbol ? ` ${t.symbol}` : '',
    amount: money(t.amount, { digits: 0, currency }),
  });
  const result =
    t.result === null
      ? ''
      : tr('investments.resultPart', { result: money(t.result, { digits: 0, sign: true, currency }) });
  return {
    date: t.date,
    kind: t.type,
    amount: t.amount,
    name: t.symbol || operationName(t),
    quantity: t.quantity,
    currency,
    text: `${operationName(t)}: ${what}${result}`,
  };
}

/** A deposit or a withdrawal on the chart of the value. */
export const flowOf = (f: { date: string; amount: number }, currency = 'PLN'): ChartMarker => ({
  date: f.date,
  kind: f.amount > 0 ? 'in' : 'out',
  amount: Math.abs(f.amount),
  name: f.amount > 0 ? tr('investments.deposit') : tr('investments.withdrawal'),
  currency,
  text: `${f.amount > 0 ? tr('investments.deposit') : tr('investments.withdrawal')}: ${money(Math.abs(f.amount), { digits: 0, currency })}`,
});

export interface YearRow {
  year: string;
  value: number;
  cost: number;
  profit: number;
  change: number;
}

export function byYear(s: Series, mode: Mode): YearRow[] {
  const rows: YearRow[] = [];
  s.dates.forEach((d, i) => {
    const next = s.dates[i + 1];
    if (next?.slice(0, 4) === d.slice(0, 4)) return;
    const profit = profitAt(s, i, mode);
    const before = rows[rows.length - 1]?.profit ?? 0;
    rows.push({ year: d.slice(0, 4), value: s.value[i], cost: s.cost[i], profit, change: profit - before });
  });
  return rows.reverse();
}

export function lasting(from: string, to: string): string {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
  if (days < 60) return plural(days, 'common.dayCount');
  const months = Math.round(days / 30.44);
  // Under two years months alone read easier.
  return months < 24 ? plural(months, 'common.monthCount') : span(months);
}

export type OperationType =
  | 'buy'
  | 'sell'
  | 'dividend'
  | 'tax'
  | 'fee'
  | 'interest'
  | 'deposit'
  | 'withdrawal'
  | 'cfd'
  | 'other'
  | 'value';
export type OperationSource = 'file' | 'manual' | 'mcp' | 'mail';

export const OPERATION_NAMES: Record<OperationType, string> = {
  buy: tr('investments.buy'),
  sell: tr('investments.sell'),
  dividend: tr('investments.dividend'),
  tax: tr('investments.tax'),
  fee: tr('investments.feeName'),
  interest: tr('common.interest'),
  deposit: tr('investments.depositName'),
  withdrawal: tr('investments.withdrawalName'),
  cfd: 'CFD',
  other: tr('investments.otherOperation'),
  value: tr('investments.accountValueName'),
};
/** A redemption is saved as a sale, but nobody sold anything. */
export const operationName = (o: { type: OperationType; redemption?: boolean }) =>
  o.redemption ? tr('investments.redemption') : OPERATION_NAMES[o.type];
export const operationIcon = (o: { type: OperationType; redemption?: boolean }): IconName =>
  o.redemption ? 'redemption' : OPERATION_ICONS[o.type];
const OPERATION_ICONS: Record<OperationType, IconName> = {
  buy: 'buy',
  sell: 'sell',
  dividend: 'dividend',
  tax: 'tax',
  fee: 'fee',
  interest: 'interest',
  deposit: 'payIn',
  withdrawal: 'payOut',
  cfd: 'cfd',
  other: 'otherOperation',
  value: 'valuation',
};
export const SOURCE_NAMES: Record<OperationSource, string> = {
  file: tr('investments.sourceFile'),
  manual: tr('investments.sourceManual'),
  mcp: tr('investments.sourceAgent'),
  mail: tr('investments.sourceMail'),
};

/** A row of the list of operations. */
export interface Operation {
  id: number;
  time: string;
  type: OperationType;
  /** Bonds paid back by the issuer; the type is then `sell`. */
  redemption: boolean;
  source: OperationSource;
  quantity: number | null;
  price: number | null;
  amount: number;
  comment: string;
  account: string;
  currency: string;
  instrumentId: number | null;
  symbol: string | null;
  name: string | null;
  canChange: boolean;
  /** Amount and price of one share in the picked currency, or as booked. */
  shown: { amount: number; currency: string; price: number | null; priceCurrency: string };
  /** Of a purchase until today, of a sale at its day; null for anything else. */
  outcome: { result: number; pct: number | null; currency: string } | null;
}

/** Sums of every operation the filters let through; the amount is what they moved on the accounts. */
export interface OperationTotals {
  currency: string;
  amount: number;
  result: number;
}

/** One operation with what became of it; from `investments/operations/:id`. */
export interface OperationDetail extends Omit<Operation, 'outcome'> {
  date: string;
  days: number;
  /** A purchase has a card to share. */
  canShare: boolean;
  /** Currency of the results and prices below. */
  resultCurrency: string;
  /** What one of today's shares cost or brought. */
  sharePrice: number | null;
  rate: { rate: number; source: 'entered' | 'account' | 'nbp'; from: string; to: string } | null;
  prices: { date: string; close: number }[];
  purchase: {
    quantity: number;
    sold: number;
    price: number;
    priceDate: string;
    value: number;
    soldResult: number;
    result: number;
    resultPct: number | null;
  } | null;
  sale: {
    cost: number;
    result: number;
    resultPct: number | null;
    now: number;
    nowDate: string;
    difference: number;
    lots: { id: number; date: string; quantity: number; cost: number; result: number }[];
  } | null;
  payout: { tax: number; net: number; count: number; total: number; totalCurrency: string } | null;
}

/** One share; from `investments/instruments/:id`. */
export interface Position {
  id: number;
  symbol: string;
  name: string;
  /** Of every price, cost and value below. */
  currency: string;
  prices: { date: string; close: number }[];
  trades: Omit<Trade, 'symbol'>[];
  lots: {
    id: number;
    date: string;
    account: string;
    days: number;
    quantity: number;
    price: number;
    cost: number;
    value: number;
    result: number;
    resultPct: number | null;
  }[];
}

export const toneOf = (x: number) => (x < 0 ? 'down' : x > 0 ? 'up' : 'none');

/** Result of each month of a year; null for months before the first trade or still to come. */
export function byMonth(s: Series, mode: Mode, year: string): (number | null)[] {
  const ends = new Map<string, number>();
  s.dates.forEach((d, i) => ends.set(d.slice(0, 7), profitAt(s, i, mode)));
  const known = [...ends.keys()];
  return Array.from({ length: 12 }, (_, m) => {
    const key = `${year}-${String(m + 1).padStart(2, '0')}`;
    const end = ends.get(key);
    if (end === undefined) return null;
    const before = known[known.indexOf(key) - 1];
    return end - (before === undefined ? 0 : ends.get(before)!);
  });
}

/** Name without the legal tail and the market, short enough for a tile. */
export const ticker = (symbol: string) => symbol.replace(/\.[A-Z]{2}$/, '');

/** What is wrong with the price of a share still held, in a few words; empty when nothing is. */
export function priceTrouble(h: Holding): string {
  if (h.bond || h.quantity <= 0 || h.priceStatus === 'pending') return '';
  if (h.priceSource !== 'traded' && !h.stale) return '';
  if (h.priceStatus === 'waiting') return tr('investments.priceWaits');
  if (h.priceStatus === 'plan') return tr('investments.priceNotInPlan');
  if (h.priceSource === 'typed') return tr('investments.staleTyped');
  return h.stale && h.priceSource === 'market' ? tr('investments.stalePrices') : tr('investments.noPrices');
}

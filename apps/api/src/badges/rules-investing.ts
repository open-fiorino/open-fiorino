import { addDays, addMonths, daysBetween } from '../common/dates.js';
import type { AssetClass, Region } from '../investments/mix.js';
import { LIMITS } from './catalogue.js';
import { type Earned, levels, once } from './engine.js';
import { inARow, lastDay, monthOf } from './months.js';

/** Investing of one person, only on accounts they own. Pure: no database, no clock. */

export interface Asset {
  assetClass: Exclude<AssetClass, 'cash'>;
  region: Region | null;
  currency: string;
  metal: boolean;
  /** Value and cost at the end of each month it was held, oldest first. */
  months: { month: string; value: number; cost: number }[];
  /** Purchases still held. */
  lots: { date: string }[];
  held: boolean;
}
export interface InvestingFacts {
  today: string;
  accounts: { wrapper: string; broker: string; since: string }[];
  /** Whether everything sold had been bought: otherwise results are not known. */
  whole: boolean;
  /** Each day from the first purchase: value, result so far, value known only as stated. */
  days: { date: string; value: number; pnl: number; stated: number }[];
  trades: {
    date: string;
    type: 'buy' | 'sell';
    amount: number;
    assetClass: AssetClass;
    redemption: boolean;
  }[];
  assets: Asset[];
  /** Free cash of the accounts; null: not known. */
  cash: number | null;
  dividend: string | null;
  /** Own money paid in, in zloty. */
  deposits: { date: string; amount: number; wrapper: string }[];
  /** What was paid to IKE and IKZE in each year with known limits. */
  limits: { year: number; kind: 'ike' | 'ikze'; paid: number; limit: number }[];
  /** Usual spending of a month; null: not known. */
  spending: number | null;
  /** Price level at the end of years; missing: not known. */
  prices: Record<number, number>;
  /** The day the portfolio came back to its plan after it had left it. */
  backOnPlan: string | null;
}

const firstOf = (days: (string | null | undefined)[]) =>
  days.filter((d): d is string => !!d).sort()[0] ?? null;

/**
 * Growth of money in the portfolio without what was paid in or taken out: 1 on the first day. Days without any
 * value to grow from keep it still.
 */
export function growth(days: InvestingFacts['days']): { date: string; index: number }[] {
  let index = 1;
  return days.map((d, i) => {
    const before = days[i - 1];
    if (before) {
      const result = d.pnl - before.pnl;
      const flow = d.value - before.value - result;
      const base = before.value - before.stated + Math.max(0, flow - (d.stated - before.stated));
      if (base > 0.005) index *= Math.max(0, 1 + result / base);
    }
    return { date: d.date, index };
  });
}

/** Falls of at least `LIMITS.drop` from the highest point: the day each was reached and the day it was made up for. */
export function drops(line: { date: string; index: number }[]) {
  const out: { from: string; back: string | null }[] = [];
  let peak = 0;
  let low: { from: string; back: string | null } | null = null;
  for (const p of line) {
    // The same price again is the same height, though a long product of daily changes may miss it by a hair.
    if (p.index >= peak * (1 - 1e-9)) {
      if (low) low.back = p.date;
      low = null;
      peak = Math.max(peak, p.index);
    } else if (!low && p.index <= peak * (1 - LIMITS.drop)) {
      low = { from: p.date, back: null };
      out.push(low);
    }
  }
  return out;
}

export function investingBadges(f: InvestingFacts): Earned[] {
  const { today, trades, assets } = f;
  const buys = trades.filter((t) => t.type === 'buy');
  const sells = trades.filter((t) => t.type === 'sell' && !t.redemption);
  const first = buys[0]?.date ?? null;
  const since = (wrapper: string) => firstOf(f.accounts.map((a) => (a.wrapper === wrapper ? a.since : null)));
  const [ike, ikze, oki] = [since('ike'), since('ikze'), since('oki')];
  const all = (days: (string | null)[]) =>
    days.every(Boolean) ? days.toSorted((a, b) => a!.localeCompare(b!)).at(-1) : null;
  const held = assets.filter((a) => a.held);
  const brokers = [...new Set(f.accounts.map((a) => a.broker))].map((b) =>
    firstOf(f.accounts.map((a) => (a.broker === b ? a.since : null)))!,
  );

  return [
    ...levels(
      'investingYears',
      LIMITS.yearsInvesting.map((n) =>
        first && addMonths(first, 12 * n) <= today ? addMonths(first, 12 * n) : null,
      ),
    ),
    ...levels(
      'paidIn',
      LIMITS.paidInMonths.map((n) => paidIn(f, n)),
    ),
    ...levels(
      'retirement',
      LIMITS.retirementShare.map((share) => retirement(f, share)),
    ),
    ...levels(
      'severalBaskets',
      [1, 2, 3].map((n) => classesHeld(assets, n)),
    ),

    ...once('brokerAccount', firstOf(f.accounts.map((a) => a.since))),
    ...once('firstPurchase', first),
    ...once('firstDividend', f.dividend),
    ...once('firstBond', buys.find((b) => b.assetClass === 'bond')?.date),
    ...once('firstEtf', buys.find((b) => b.assetClass === 'fund')?.date),

    ...once('ikeAccount', ike),
    ...once('ikzeAccount', ikze),
    ...once('okiAccount', oki),
    ...once('ppkAccount', since('ppk')),
    ...once('futureSet', all([ike, ikze, oki])),
    ...once('fullIke', fullYear(f, 'ike')),
    ...once('fullIkze', fullYear(f, 'ikze')),
    ...once('threeYears', threeYears(f)),

    ...once('twoBrokers', brokers.sort()[1]),
    ...once(
      'preciousMetal',
      monthWith(assets, (now) => now.some((a) => a.metal)),
    ),
    ...once(
      'threeRegions',
      monthWith(assets, (now) => new Set(now.flatMap((a) => a.region ?? [])).size >= 3),
    ),
    ...once(
      'threeCurrencies',
      monthWith(assets, (now) => new Set(now.map((a) => a.currency)).size >= 3),
    ),
    ...once(
      'calmPart',
      monthWith(assets, (now, month) => {
        const value = (xs: Asset[]) => xs.reduce((s, a) => s + valueIn(a, month), 0);
        const whole = value(now);
        return whole > 0 && value(now.filter((a) => a.assetClass === 'bond')) >= LIMITS.calmShare * whole;
      }),
    ),
    ...once(
      'collector',
      monthWith(assets, (now) => now.length >= LIMITS.assets),
    ),
    ...once(
      'fourParts',
      (f.cash ?? 0) > 0 &&
        held.some((a) => a.metal) &&
        (['stock', 'bond'] as const).every((c) => held.some((a) => a.assetClass === c && !a.metal))
        ? today
        : null,
    ),
    ...once('noDominance', noDominance(assets)),
    ...once('balance', f.backOnPlan),

    ...once('yearWithoutSale', yearWithout(f, sells)),
    ...once(
      'longDistance',
      firstOf(assets.flatMap((a) => a.lots.map((l) => addMonths(l.date, 12 * LIMITS.yearsHeld)))),
    ),
    ...once('fridayThirteenth', buys.find((b) => b.date.endsWith('-13') && weekday(b.date) === 5)?.date),
    ...once('hotMonth', hotMonth(trades)),
    ...(f.whole ? results(f, sells) : []),
  ].filter((e) => e.on <= today);
}

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const valueIn = (a: Asset, month: string) => a.months.find((m) => m.month === month)?.value ?? 0;

/** The end of the first month whose held assets are as asked. */
function monthWith(assets: Asset[], is: (held: Asset[], month: string) => boolean): string | null {
  const months = [...new Set(assets.flatMap((a) => a.months.map((m) => m.month)))].sort();
  const month = months.find((m) =>
    is(
      assets.filter((a) => valueIn(a, m) > 0),
      m,
    ),
  );
  return month ? lastDay(month) : null;
}
const classesHeld = (assets: Asset[], n: number) =>
  monthWith(assets, (now) => new Set(now.map((a) => (a.metal ? 'metal' : a.assetClass))).size >= n);

function paidIn({ deposits, spending }: InvestingFacts, months: number): string | null {
  if (spending === null) return null;
  let sum = 0;
  return deposits.find((d) => (sum += d.amount) >= months * spending)?.date ?? null;
}

/** The first day payments to one IKE or IKZE in a year reached a share of its limit; 0: the first payment ever. */
function retirement(f: InvestingFacts, share: number): string | null {
  const own = f.deposits.filter((d) => d.wrapper === 'ike' || d.wrapper === 'ikze');
  if (!share) return own[0]?.date ?? null;
  return firstOf(
    f.limits
      .filter((l) => l.paid >= share * l.limit - 0.005)
      .map((l) => {
        let sum = 0;
        const year = own.filter((d) => d.wrapper === l.kind && d.date.startsWith(`${l.year}-`));
        const day = year.find((d) => (sum += d.amount) >= share * l.limit - 0.005)?.date;
        // Paid more than the file shows, as stated by the person: the last payment known, or the end of the year.
        return day ?? year.at(-1)?.date ?? `${l.year}-12-31`;
      }),
  );
}
const fullYear = (f: InvestingFacts, kind: 'ike' | 'ikze') =>
  retirement({ ...f, limits: f.limits.filter((l) => l.kind === kind) }, 1);

function threeYears({ deposits }: InvestingFacts): string | null {
  const first = new Map<number, string>();
  for (const d of deposits)
    if (d.wrapper === 'ike' || d.wrapper === 'ikze') {
      const y = Number(d.date.slice(0, 4));
      if (!first.has(y)) first.set(y, d.date);
    }
  return firstOf([...first].map(([y, day]) => (first.has(y - 1) && first.has(y - 2) ? day : null)));
}

function noDominance(assets: Asset[]): string | null {
  const months = [...new Set(assets.flatMap((a) => a.months.map((m) => m.month)))].sort();
  const calm = (month: string) => {
    const whole = assets.reduce((s, a) => s + valueIn(a, month), 0);
    return (
      whole > 0 &&
      assets.every((a) => a.assetClass !== 'stock' || valueIn(a, month) <= LIMITS.oneCompany * whole + 0.005)
    );
  };
  const month = inARow(months, LIMITS.monthsWithoutDominance, calm);
  return month ? lastDay(month) : null;
}

/** A year with something held on every day of it and nothing sold. */
function yearWithout({ days }: InvestingFacts, sells: { date: string }[]): string | null {
  const sold = new Set(sells.map((s) => s.date));
  let from: string | null = null;
  for (const d of days) {
    if (d.value - d.stated <= 0.005 || sold.has(d.date)) from = null;
    else from ??= d.date;
    if (from && d.date >= addMonths(from, 12)) return addMonths(from, 12);
  }
  return null;
}

function hotMonth(trades: { date: string }[]): string | null {
  const count = new Map<string, number>();
  for (const t of trades) {
    const n = (count.get(monthOf(t.date)) ?? 0) + 1;
    count.set(monthOf(t.date), n);
    if (n === LIMITS.tradesInMonth) return t.date;
  }
  return null;
}

/** Badges that need the result of the portfolio. */
function results(f: InvestingFacts, sells: { date: string; amount: number }[]): Earned[] {
  const { days, today, trades, assets, prices } = f;
  if (!days.length) return [];
  const line = growth(days);
  const at = (day: string) => line.findLast((p) => p.date <= day)?.index ?? null;
  const months = [...new Set(days.map((d) => monthOf(d.date)))].filter((m) => lastDay(m) < today);
  /** Growth in a month or a year held from its first day to the last. */
  const over = (from: string, to: string) => {
    const [a, b] = [at(from), at(to)];
    const start = days.findLast((d) => d.date <= from);
    return a && b !== null && start && start.value - start.stated > 0.005 ? b / a - 1 : null;
  };
  const inMonth = (m: string) => over(addDays(`${m}-01`, -1), lastDay(m));
  const years = [...new Set(months.map((m) => Number(m.slice(0, 4))))]
    .filter((y) => `${y}-12-31` < today)
    .map((y) => ({ y, gain: over(`${y - 1}-12-31`, `${y}-12-31`) }));
  const falls = drops(line);
  const times = (n: number) =>
    firstOf(assets.map((a) => endOf(a.months.find((m) => m.cost > 0 && m.value >= n * m.cost)?.month)));

  return [
    ...once('rocketMonth', endOf(months.find((m) => (inMonth(m) ?? 0) >= LIMITS.rocket))),
    ...once('greenYear', endOfYear(years.find((y) => (y.gain ?? 0) > 0)?.y)),
    ...once('greenStreak', endOf(inARow(months, LIMITS.greenMonths, (m) => (inMonth(m) ?? 0) > 0))),
    ...once('doubled', times(2)),
    ...once('tenTimes', times(10)),
    ...once('backFromBottom', firstOf(falls.map((d) => d.back))),
    ...once('newPeak', newPeak(days)),
    ...once(
      'beatInflation',
      endOfYear(
        years.find(({ y, gain }) => {
          const [now, before] = [prices[y], prices[y - 1]];
          return gain !== null && !!now && !!before && gain > now / before - 1;
        })?.y,
      ),
    ),
    ...once('sellOff', sellOff(days, months, sells)),
    ...once(
      'boughtTheDip',
      firstOf(
        falls.map(
          ({ from, back }) =>
            trades.find((t) => t.type === 'buy' && t.date >= from && (!back || t.date < back))?.date,
        ),
      ),
    ),
    ...once(
      'steelNerves',
      firstOf(
        falls.map(({ from }) => {
          const calm = addDays(from, LIMITS.calmDays);
          return calm <= today && !sells.some((s) => s.date >= from && s.date <= calm) ? calm : null;
        }),
      ),
    ),
  ];
}
const endOf = (month: string | null | undefined) => (month ? lastDay(month) : null);
const endOfYear = (year: number | undefined) => (year ? `${year}-12-31` : null);

/** The highest result so far after at least a year below the one before. */
function newPeak(days: InvestingFacts['days']): string | null {
  let best = { date: '', pnl: 0 };
  for (const d of days) {
    if (d.pnl <= best.pnl + 0.005) continue;
    if (best.date && daysBetween(best.date, d.date) >= LIMITS.peakWaitDays) return d.date;
    best = d;
  }
  return null;
}

function sellOff(days: InvestingFacts['days'], months: string[], sells: { date: string; amount: number }[]) {
  const month = months.find((m) => {
    const start = days.findLast((d) => d.date < `${m}-01`);
    const had = start ? start.value - start.stated : 0;
    const sold = sells.filter((s) => monthOf(s.date) === m).reduce((s, x) => s + x.amount, 0);
    return had > 0.005 && sold >= LIMITS.soldShare * had;
  });
  return endOf(month);
}

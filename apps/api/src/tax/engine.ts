/**
 * PIT-38 for one year from broker operations. Pure: no database, no clock.
 * Money in PLN; an amount in a foreign account currency goes through the rate of the last NBP table
 * before the day of the operation.
 */
import { type EngineInstrument, splitFactor } from '../investments/engine.js';
import type { YearRules } from './rules.js';

export interface TaxOp {
  id: number;
  accountId: number;
  account: string;
  instrumentId: number | null;
  symbol: string;
  name: string;
  type: string;
  date: string;
  time: string;
  quantity: number | null;
  price: number | null;
  /** Account currency, signed. */
  amount: number;
  currency: string;
}

export interface Rate {
  rate: number;
  date: string;
}

/** Rate of the last NBP table published before the day; null when none is known. */
export type RateBefore = (currency: string, date: string) => Rate | null;

/** A loss typed in by hand: its year, its amount and how much of it earlier returns used. */
export interface LossEntry {
  year: number;
  amount: number;
  deducted: number;
}

export interface SalePart {
  date: string;
  quantity: number;
  amount: number;
  currency: string;
  rate: Rate | null;
  cost: number;
}

export interface Sale {
  id: number;
  date: string;
  account: string;
  symbol: string;
  name: string;
  quantity: number;
  amount: number;
  currency: string;
  rate: Rate | null;
  revenue: number;
  cost: number;
  /** Separate commission rows on the account, already inside `cost`. */
  fees: number;
  result: number;
  bought: SalePart[];
}

export interface Missing {
  date: string;
  account: string;
  symbol: string;
  /** What is missing, said in full. */
  text: string;
}

export interface Loss {
  year: number;
  amount: number;
  deducted: number;
  left: number;
  /** Most this year may take under the rules. */
  limit: number;
  used: number;
  source: 'manual' | 'computed';
  /** A later year that could not be counted, so how much of this loss it took is unknown. */
  gap: number | null;
}

export interface DividendRow {
  date: string;
  symbol: string;
  name: string;
  country: string | null;
  gross: number;
  withheld: number;
  treatyRate: number | null;
  /** Tax paid abroad that may be deducted. */
  credit: number;
}

export interface Dividends {
  rows: DividendRow[];
  gross: number;
  tax: number;
  credit: number;
  due: number;
  /** Polish dividends: the tax is taken by the payer and does not go into PIT-38. */
  polish: number;
  missingTreaty: string[];
}

export interface Pit38 {
  year: number;
  complete: boolean;
  missing: Missing[];
  sales: Sale[];
  revenue: number;
  cost: number;
  fees: number;
  income: number;
  loss: number;
  losses: Loss[];
  deduction: number;
  base: number;
  /** 19% of the base, in groszy. */
  tax: number;
  /** The same in full złoty. */
  taxDue: number;
  dividends: Dividends;
  total: number;
}

const round2 = (x: number) => Math.round((x + Number.EPSILON * Math.sign(x)) * 100) / 100;
/** Full złoty: below 50 groszy down, from 50 up (Ordynacja podatkowa art. 63 § 1). */
export const roundZl = (x: number) => Math.floor(round2(x) + 0.5);
const sum = (xs: number[]) => round2(xs.reduce((s, x) => s + x, 0));
const EPS = 1e-7;

/** Country of a listing from the market suffix: `AAPL.US` → `US`. */
export const countryOf = (symbol: string) => /\.([A-Z]{2})(?:_\d+)?$/.exec(symbol.toUpperCase())?.[1] ?? null;

interface Lot {
  date: string;
  quantity: number;
  amount: number;
  currency: string;
  rate: Rate | null;
  cost: number;
  fee: number;
  /** False when the price or the commission of the purchase had no NBP rate. */
  known: boolean;
}

interface YearSales {
  sales: Sale[];
  missing: Missing[];
}

/** FIFO over every account and instrument; sales grouped by year. */
export function sales(
  ops: TaxOp[],
  instruments: Map<number, EngineInstrument>,
  rateBefore: RateBefore,
): Map<number, YearSales> {
  const sorted = [...ops].sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.time.localeCompare(b.time) ||
      Number(a.type === 'sell') - Number(b.type === 'sell') ||
      a.id - b.id,
  );
  const pln = (o: { currency: string; date: string; amount: number }) => {
    if (o.currency === 'PLN') return { rate: null, value: o.amount, known: true };
    const r = rateBefore(o.currency, o.date);
    return { rate: r, value: r ? o.amount * r.rate : 0, known: r !== null };
  };
  const trades = sorted.filter((o) => o.instrumentId !== null && (o.type === 'buy' || o.type === 'sell'));
  // A commission row belongs to the trade of the same instrument on the same account and day.
  const fees = new Map<number, number>();
  const feeMissing: TaxOp[] = [];
  const feeUnknown = new Set<number>();
  for (const f of sorted.filter((o) => o.type === 'fee' && o.instrumentId !== null)) {
    const same = trades.filter(
      (t) => t.accountId === f.accountId && t.instrumentId === f.instrumentId && t.date === f.date,
    );
    const trade = same.find((t) => t.time === f.time) ?? same[0];
    if (!trade) continue;
    const v = pln(f);
    if (!v.known) {
      feeMissing.push(f);
      feeUnknown.add(trade.id);
    }
    fees.set(trade.id, (fees.get(trade.id) ?? 0) - v.value);
  }

  const out = new Map<number, YearSales>();
  const yearOf = (d: string) => {
    const y = Number(d.slice(0, 4));
    let s = out.get(y);
    if (!s) out.set(y, (s = { sales: [], missing: [] }));
    return s;
  };
  for (const f of feeMissing) {
    yearOf(f.date).missing.push({
      date: f.date,
      account: f.account,
      symbol: f.symbol,
      text: `Brak kursu NBP ${f.currency} sprzed ${f.date} do prowizji.`,
    });
  }

  const lots = new Map<string, Lot[]>();
  /** Positions that once sold more than they had: every later sale from them is doubtful too. */
  const broken = new Set<string>();
  for (const o of trades) {
    const key = `${o.accountId}|${o.instrumentId}`;
    const ins = instruments.get(o.instrumentId!);
    const quantity = (o.quantity ?? 0) * (ins ? splitFactor(o, ins) : 1);
    if (quantity <= 0) continue;
    const v = pln(o);
    const fee = fees.get(o.id) ?? 0;
    if (!v.known) {
      yearOf(o.date).missing.push({
        date: o.date,
        account: o.account,
        symbol: o.symbol,
        text: `Brak kursu NBP ${o.currency} sprzed ${o.date}.`,
      });
    }
    if (o.type === 'buy') {
      const list = lots.get(key) ?? [];
      list.push({
        date: o.date,
        quantity,
        amount: -o.amount,
        currency: o.currency,
        rate: v.rate,
        cost: -v.value + fee,
        fee,
        known: v.known && !feeUnknown.has(o.id),
      });
      lots.set(key, list);
      continue;
    }
    const list = lots.get(key) ?? [];
    let left = quantity;
    const bought: SalePart[] = [];
    let boughtFees = 0;
    const unknownFrom = new Set<string>();
    while (left > EPS && list.length) {
      const lot = list[0];
      const take = Math.min(left, lot.quantity);
      const share = take / lot.quantity;
      bought.push({
        date: lot.date,
        quantity: take,
        amount: lot.amount * share,
        currency: lot.currency,
        rate: lot.rate,
        cost: lot.cost * share,
      });
      boughtFees += lot.fee * share;
      if (!lot.known) unknownFrom.add(lot.date);
      lot.amount -= lot.amount * share;
      lot.cost -= lot.cost * share;
      lot.fee -= lot.fee * share;
      lot.quantity -= take;
      left -= take;
      if (lot.quantity <= EPS) list.shift();
    }
    const year = yearOf(o.date);
    if (left > quantity * 1e-4) broken.add(key);
    if (broken.has(key)) {
      year.missing.push({
        date: o.date,
        account: o.account,
        symbol: o.symbol,
        text:
          left > quantity * 1e-4
            ? `Sprzedaż ${fmtQty(quantity)} szt. bez zakupu ${fmtQty(left)} szt. Wgraj starszą historię rachunku.`
            : 'Wcześniejsza sprzedaż tego waloru nie ma zakupu, więc kolejka FIFO jest niepewna.',
      });
    }
    for (const d of unknownFrom) {
      year.missing.push({
        date: o.date,
        account: o.account,
        symbol: o.symbol,
        text: `Brak kursu NBP do zakupu z ${d}, z którego pochodzi ta sprzedaż.`,
      });
    }
    const revenue = round2(v.value);
    const cost = round2(bought.reduce((s, b) => s + b.cost, 0) + fee);
    year.sales.push({
      id: o.id,
      date: o.date,
      account: o.account,
      symbol: o.symbol,
      name: o.name,
      quantity,
      amount: o.amount,
      currency: o.currency,
      rate: v.rate,
      revenue,
      cost,
      fees: round2(fee + boughtFees),
      result: round2(revenue - cost),
      bought: bought.map((b) => ({ ...b, amount: round2(b.amount), cost: round2(b.cost) })),
    });
  }
  return out;
}

const fmtQty = (q: number) => String(Math.round(q * 1e6) / 1e6).replace('.', ',');

/** Dochód (positive) or strata (negative) of one year; null when the year cannot be counted. */
const incomeOf = (y: YearSales | undefined) =>
  !y ? 0 : y.missing.length ? null : sum(y.sales.map((s) => s.revenue)) - sum(y.sales.map((s) => s.cost));

/**
 * Losses of the years before, oldest first, and how much of each this year takes. Losses not typed in
 * come from the counted years; earlier years are assumed to have taken as much as they could.
 */
export function deductLosses(
  year: number,
  bySale: Map<number, YearSales>,
  manual: LossEntry[],
  rules: Pick<YearRules, 'lossYears' | 'lossShare' | 'lossOnce'>,
): Loss[] {
  const typed = new Map(manual.map((m) => [m.year, m]));
  const first = year - rules.lossYears;
  const pool: (Loss & { once: boolean })[] = [];
  const counted = [...bySale.keys()].filter((y) => y < year);
  const start = Math.min(first, ...counted);
  for (let y = start; y <= year; y++) {
    const open = pool.filter((l) => l.year >= y - rules.lossYears && l.year < y && l.left > 0.004);
    const income = y === year ? null : incomeOf(bySale.get(y));
    if (y < year && income === null) {
      for (const l of open) if (l.source === 'computed' && l.gap === null) l.gap = y;
    }
    if (y < year && income !== null && income > 0) {
      let room = income;
      for (const l of open) {
        if (l.source === 'manual' || room <= 0) continue;
        const take = Math.min(limitOf(l, rules), l.left, room);
        if (take > l.amount * rules.lossShare + 0.004) l.once = true;
        l.deducted = round2(l.deducted + take);
        l.left = round2(l.left - take);
        room -= take;
      }
    }
    if (y >= year) break;
    const m = typed.get(y);
    if (m && m.amount > 0) {
      pool.push({
        year: y,
        amount: m.amount,
        deducted: m.deducted,
        left: round2(Math.max(0, m.amount - m.deducted)),
        limit: 0,
        used: 0,
        source: 'manual',
        gap: null,
        once: m.deducted > m.amount * rules.lossShare + 0.004,
      });
    } else if (!m && income !== null && income < 0) {
      pool.push({
        year: y,
        amount: round2(-income),
        deducted: 0,
        left: round2(-income),
        limit: 0,
        used: 0,
        source: 'computed',
        gap: null,
        once: false,
      });
    }
  }
  return pool
    .filter((l) => l.year >= first && l.year < year)
    .map(({ once, ...l }) => ({ ...l, limit: round2(Math.min(l.left, limitOf({ ...l, once }, rules))) }));
}

const limitOf = (l: { amount: number; once: boolean }, rules: Pick<YearRules, 'lossShare' | 'lossOnce'>) =>
  l.once ? l.amount * rules.lossShare : Math.max(l.amount * rules.lossShare, rules.lossOnce);

export function dividends(
  ops: TaxOp[],
  year: number,
  rateBefore: RateBefore,
  rules: Pick<YearRules, 'rate' | 'treaty'>,
): { result: Dividends; missing: Missing[] } {
  const missing: Missing[] = [];
  const groups = new Map<string, DividendRow>();
  for (const o of ops) {
    if (o.instrumentId === null || !o.date.startsWith(`${year}-`)) continue;
    if (o.type !== 'dividend' && !(o.type === 'tax' && o.amount < 0)) continue;
    let value = o.amount;
    if (o.currency !== 'PLN') {
      const r = rateBefore(o.currency, o.date);
      if (!r) {
        missing.push({
          date: o.date,
          account: o.account,
          symbol: o.symbol,
          text: `Brak kursu NBP ${o.currency} sprzed ${o.date} do dywidendy.`,
        });
        continue;
      }
      value = o.amount * r.rate;
    }
    const key = `${o.instrumentId}|${o.date}`;
    let g = groups.get(key);
    if (!g) {
      const country = countryOf(o.symbol);
      g = {
        date: o.date,
        symbol: o.symbol,
        name: o.name,
        country,
        gross: 0,
        withheld: 0,
        treatyRate: country ? (rules.treaty[country]?.rate ?? null) : null,
        credit: 0,
      };
      groups.set(key, g);
    }
    if (o.type === 'dividend') g.gross += value;
    else g.withheld -= value;
  }
  const all = [...groups.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol),
  );
  const polish = sum(all.filter((g) => g.country === 'PL').map((g) => g.gross));
  const rows: DividendRow[] = all
    .filter((g) => g.country !== 'PL')
    .map((g) => {
      const gross = round2(g.gross);
      const withheld = round2(g.withheld);
      const credit =
        g.treatyRate === null
          ? 0
          : Math.min(withheld, round2(gross * g.treatyRate), round2(gross * rules.rate));
      return { ...g, gross, withheld, credit: round2(Math.max(0, credit)) };
    });
  const missingTreaty = [
    ...new Set(rows.filter((r) => r.treatyRate === null && r.withheld > 0).map((r) => r.country ?? r.symbol)),
  ];
  const gross = sum(rows.map((r) => r.gross));
  const tax = round2(gross * rules.rate);
  const credit = Math.min(tax, sum(rows.map((r) => r.credit)));
  return {
    result: {
      rows,
      gross,
      tax,
      credit,
      due: Math.max(0, roundZl(tax - credit)),
      polish,
      missingTreaty,
    },
    missing,
  };
}

/** The whole return for `year`. Only ordinary accounts belong in `ops`. */
export function pit38(
  ops: TaxOp[],
  instruments: Map<number, EngineInstrument>,
  rateBefore: RateBefore,
  year: number,
  manualLosses: LossEntry[],
  rules: YearRules,
): Pit38 {
  const all = sales(ops, instruments, rateBefore);
  const mine = all.get(year) ?? { sales: [], missing: [] };
  const div = dividends(ops, year, rateBefore, rules);
  const missing = [...mine.missing, ...div.missing];
  for (const c of div.result.missingTreaty) {
    missing.push({
      date: `${year}-12-31`,
      account: '',
      symbol: c,
      text: `Nie znamy stawki z umowy o unikaniu podwójnego opodatkowania dla kraju ${c}.`,
    });
  }
  const revenue = sum(mine.sales.map((s) => s.revenue));
  const cost = sum(mine.sales.map((s) => s.cost));
  const fees = sum(mine.sales.map((s) => s.fees));
  const diff = round2(revenue - cost);
  const income = Math.max(0, diff);
  const losses = deductLosses(year, all, manualLosses, rules);
  if (income > 0) {
    for (const l of losses.filter((x) => x.gap !== null && x.limit > 0)) {
      missing.push({
        date: `${l.gap}-12-31`,
        account: '',
        symbol: '',
        text: `Nie da się policzyć roku ${l.gap}, więc nie wiadomo, ile straty z ${l.year} wtedy odliczono. Wpisz tę stratę ręcznie.`,
      });
    }
  }
  // Nothing is deducted from a result that cannot be counted.
  let room = missing.length ? 0 : income;
  for (const l of losses) {
    l.used = round2(Math.min(l.limit, room));
    room = round2(room - l.used);
  }
  const deduction = sum(losses.map((l) => l.used));
  const base = roundZl(income - deduction);
  const tax = round2(base * rules.rate);
  const taxDue = roundZl(tax);
  return {
    year,
    complete: missing.length === 0,
    missing,
    sales: mine.sales,
    revenue,
    cost,
    fees,
    income,
    loss: Math.max(0, -diff),
    losses,
    deduction,
    base,
    tax,
    taxDue,
    dividends: div.result,
    total: taxDue + div.result.due,
  };
}

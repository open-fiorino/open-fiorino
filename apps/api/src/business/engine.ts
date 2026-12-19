import { grosze, round2, sumMoney } from '../common/money.js';
import { addMonths } from '../envelopes/engine.js';
import { addMonths as shiftDate } from '../loans/engine.js';
import type { BusinessRules } from './rules.js';

export const TAX_FORMS = ['scale', 'linear', 'lump'] as const;
export const ZUS_KINDS = ['start', 'preferential', 'small_plus', 'full'] as const;
export const VAT_KINDS = ['exempt', 'monthly', 'quarterly'] as const;
export type TaxForm = (typeof TAX_FORMS)[number];
export type ZusKind = (typeof ZUS_KINDS)[number];
export type VatKind = (typeof VAT_KINDS)[number];

export interface Settings {
  tax: TaxForm;
  lumpRate: number | null;
  zus: ZusKind;
  zusBase: number | null;
  sickness: boolean;
  vat: VatKind;
}

/** Money of a business account in one month, with VAT as it left or came in. */
export interface MonthFlow {
  month: string;
  revenue: number;
  costs: number;
}

export type DueKind = 'zus' | 'pit' | 'vat';

export interface Due {
  kind: DueKind;
  date: string;
  amount: number;
  /** Month or `RRRR-Qn` the payment settles. */
  period: string;
}

const dueOn = (month: string, day: number) => `${addMonths(month, 1)}-${String(day).padStart(2, '0')}`;
const quarterEnd = (month: string) => {
  const m = Number(month.slice(5, 7));
  return `${month.slice(0, 4)}-${String(Math.ceil(m / 3) * 3).padStart(2, '0')}`;
};

/** Monthly social contributions; the Labour Fund only from a base of at least the minimum wage. */
export function socialOf(rules: BusinessRules, s: Pick<Settings, 'zus' | 'zusBase' | 'sickness'>) {
  const base =
    s.zus === 'full'
      ? rules.fullBase
      : s.zus === 'preferential'
        ? rules.preferentialBase
        : s.zus === 'small_plus'
          ? Math.min(rules.fullBase, Math.max(rules.preferentialBase, s.zusBase ?? rules.fullBase))
          : 0;
  const part = (rate: number) => round2(base * rate);
  const items = {
    pension: part(rules.social.pension),
    disability: part(rules.social.disability),
    sickness: s.sickness ? part(rules.social.sickness) : 0,
    accident: part(rules.social.accident),
    labourFund: base >= rules.minimumWage ? part(rules.social.labourFund) : 0,
  };
  return { base, ...items, total: sumMoney(Object.values(items)) };
}

/** Monthly health contribution; for the lump sum by revenue from the start of the year. */
export function healthOf(
  rules: BusinessRules,
  tax: TaxForm,
  month: string,
  income: number,
  yearRevenue: number,
) {
  if (tax === 'lump') return rules.health.lump.find((t) => yearRevenue <= t.upTo)!.amount;
  const minimum = month.endsWith('-01') ? rules.health.minimumJanuary : rules.health.minimum;
  return Math.max(minimum, round2(rules.health[tax] * Math.max(0, income)));
}

/** Income tax from the start of the year, in whole złoty. */
export function yearTax(
  rules: BusinessRules,
  s: Pick<Settings, 'tax' | 'lumpRate'>,
  y: { revenue: number; costs: number; social: number; labourFund: number; health: number },
): number {
  const p = rules.pit;
  if (s.tax === 'lump') {
    const base = y.revenue - (y.social - y.labourFund) - rules.health.lumpShare * y.health;
    return Math.round(((s.lumpRate ?? 0) / 100) * Math.max(0, base));
  }
  const income = y.revenue - y.costs - y.social;
  if (s.tax === 'linear') {
    return Math.round(p.linear * Math.max(0, income - Math.min(y.health, rules.health.linearLimit)));
  }
  const tax =
    income <= p.threshold
      ? p.low * income - p.reducing
      : p.low * p.threshold - p.reducing + p.high * (income - p.threshold);
  return Math.round(Math.max(0, tax));
}

/**
 * What a month owes: ZUS (social and health), the income tax advance and VAT, each with its due date.
 * The advance is the tax from the start of the year minus the tax until the month before.
 * VAT: 23% of what came in minus what went out; quarterly, everything of the quarter so far.
 * Months of the year before the first one with money do not count, as the business did not run yet.
 */
export function settle(rules: BusinessRules, s: Settings, flows: MonthFlow[], month: string) {
  const year = month.slice(0, 4);
  const byMonth = new Map(flows.map((f) => [f.month, f]));
  const net = (gross: number) => (s.vat === 'exempt' ? gross : gross / (1 + rules.vat));
  const social = socialOf(rules, s);
  const months: string[] = [];
  for (let m = `${year}-01`; m <= month; m = addMonths(m, 1)) {
    if (months.length || byMonth.has(m) || m === month) months.push(m);
  }
  const y = { revenue: 0, costs: 0, social: 0, labourFund: 0, health: 0 };
  let before = 0;
  let health = 0;
  for (const m of months) {
    const f = byMonth.get(m) ?? { month: m, revenue: 0, costs: 0 };
    const revenue = net(f.revenue);
    const costs = net(f.costs);
    before = m === month ? yearTax(rules, s, y) : before;
    y.revenue += revenue;
    y.costs += costs;
    y.social += social.total;
    y.labourFund += social.labourFund;
    health = healthOf(rules, s.tax, m, revenue - costs - social.total, y.revenue);
    y.health += health;
  }
  const pit = Math.max(0, yearTax(rules, s, y) - before);

  const vatOf = (list: string[]) => {
    const f = list.map((m) => byMonth.get(m) ?? { month: m, revenue: 0, costs: 0 });
    const balance = sumMoney(f.map((x) => x.revenue)) - sumMoney(f.map((x) => x.costs));
    return round2(Math.max(0, (balance * rules.vat) / (1 + rules.vat)));
  };
  const end = quarterEnd(month);
  const quarter = [addMonths(end, -2), addMonths(end, -1), end].filter((m) => m <= month);
  const dues: Due[] = [
    {
      kind: 'zus',
      date: dueOn(month, rules.due.zus),
      amount: sumMoney([social.total, health]),
      period: month,
    },
    { kind: 'pit', date: dueOn(month, rules.due.pit), amount: pit, period: month },
  ];
  if (s.vat === 'monthly') {
    dues.push({ kind: 'vat', date: dueOn(month, rules.due.vat), amount: vatOf([month]), period: month });
  } else if (s.vat === 'quarterly') {
    dues.push({
      kind: 'vat',
      date: dueOn(end, rules.due.vat),
      amount: vatOf(quarter),
      period: `${year}-Q${Math.ceil(Number(end.slice(5, 7)) / 3)}`,
    });
  }
  return { month, social, health, pit, dues: dues.filter((d) => d.amount > 0) };
}

/** Payments to ZUS and the tax office, which the reserve covers and the monthly costs leave out. */
export function publicDue(text: string): DueKind | null {
  if (/\bzus\b|zaklad ubezpieczen/.test(text)) return 'zus';
  if (/\bvat\b|\bjpk/.test(text)) return 'vat';
  if (/\bpit\b|\bppe\b|urzad skarbowy|mikrorachunek/.test(text)) return 'pit';
  return null;
}

export interface BusinessTx {
  date: string;
  amount: number;
  /** Normalized description and counterparty. */
  text: string;
  /** Money sent to a home account of the household. */
  payout: boolean;
}

/** Revenue, costs, payouts and paid taxes of each month; payouts and taxes are no costs. */
export function monthFlows(txs: BusinessTx[]) {
  const out = new Map<string, MonthFlow & { payouts: number; paid: Set<DueKind> }>();
  for (const t of txs) {
    const month = t.date.slice(0, 7);
    let f = out.get(month);
    if (!f) out.set(month, (f = { month, revenue: 0, costs: 0, payouts: 0, paid: new Set() }));
    const due = t.amount < 0 ? publicDue(t.text) : null;
    if (t.amount > 0) f.revenue = sumMoney([f.revenue, t.amount]);
    else if (t.payout) f.payouts = sumMoney([f.payouts, -t.amount]);
    else if (due) f.paid.add(due);
    else f.costs = sumMoney([f.costs, -t.amount]);
  }
  return out;
}

export interface PayoutMonth {
  month: string;
  /** Without VAT; null before the first transaction or when the VAT rate of its year is not confirmed. */
  revenue: number | null;
  payouts: number | null;
}

/**
 * Revenue and payouts to home of the `count` months up to `month`, and the part of the revenue paid out.
 * `vat` gives the rate that comes off the revenue in a year, null when it is not known.
 */
export function payoutHistory(
  flows: Map<string, MonthFlow & { payouts: number }>,
  month: string,
  vat: (year: number) => number | null,
  count = 6,
) {
  const first = [...flows.keys()].sort()[0];
  const months: PayoutMonth[] = [...Array(count)].map((_, i) => {
    const m = addMonths(month, i - count + 1);
    if (!first || m < first) return { month: m, revenue: null, payouts: null };
    const f = flows.get(m);
    const rate = vat(Number(m.slice(0, 4)));
    return {
      month: m,
      revenue: rate === null ? null : round2((f?.revenue ?? 0) / (1 + rate)),
      payouts: f?.payouts ?? 0,
    };
  });
  const known = months.filter((m) => m.revenue !== null);
  const revenue = sumMoney(known.map((m) => m.revenue!));
  const payouts = sumMoney(known.map((m) => m.payouts!));
  return { months, revenue, payouts, share: revenue > 0 ? payouts / revenue : null };
}

/** Average costs of the full months before `month`, at most `count` of them, plus monthly ZUS. */
export function monthlyCosts(flows: Map<string, MonthFlow>, month: string, zus: number, count = 3) {
  const past = [...Array(count)].map((_, i) => flows.get(addMonths(month, -1 - i))?.costs ?? 0);
  return round2(sumMoney(past) / count + zus);
}

/** Balance minus the reserve for taxes and ZUS minus `bufferMonths` of costs. */
export function safePayout(balance: number, reserve: number, costs: number, bufferMonths = 2) {
  const buffer = round2(costs * bufferMonths);
  return { buffer, safe: round2(balance - reserve - buffer) };
}

/** Each payment in date order is set aside while the balance still covers it and all before it. */
export function coverage<T extends { date: string; amount: number }>(dues: T[], balance: number) {
  let left = grosze(balance);
  return [...dues]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      left -= grosze(d.amount);
      return { ...d, covered: left >= 0, missing: left >= 0 ? 0 : Math.min(d.amount, -left / 100) };
    });
}

export interface Lease {
  firstDue: string;
  months: number;
  installment: number;
  buyout: number;
}

/** Installments paid by `day`, those left, what is left to pay without VAT and the dates. */
export function leaseStatus(l: Lease, day: string) {
  const dates = [...Array(l.months)].map((_, i) => shiftDate(l.firstDue, i));
  const paid = dates.filter((d) => d <= day).length;
  return {
    paid,
    left: l.months - paid,
    rest: round2((l.months - paid) * l.installment),
    next: dates[paid] ?? null,
    end: dates[dates.length - 1],
    dates,
  };
}

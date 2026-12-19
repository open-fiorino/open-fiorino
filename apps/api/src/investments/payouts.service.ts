import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Member } from '../common/access.js';
import { today } from '../common/dates.js';
import { round } from '../common/money.js';
import { day } from '../common/zod.js';
import { ACCOUNT_TYPES } from './brokers.js';
import { type AccountPick, InvestmentsService, MONEY } from './investments.service.js';
import { costs, isTurnover, type Payout, payouts } from './payouts.js';

const SORTS = ['time', 'name', 'kind', 'gross', 'tax', 'rate'] as const;
export const PayoutsQuery = z.strictObject({
  account: z.coerce.number().int().positive().optional(),
  accountType: z.enum(ACCOUNT_TYPES).optional(),
  money: z.enum(MONEY).optional(),
  kind: z.enum(['dividend', 'interest']).optional(),
  from: day.optional(),
  to: day.optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  sort: z.enum(SORTS.flatMap((s) => [s, `-${s}`]) as [string, ...string[]]).default('-time'),
});
export type PayoutsQuery = z.infer<typeof PayoutsQuery>;

const yearOf = (date: string) => Number(date.slice(0, 4));
const rateOf = (p: Payout) => (p.gross ? p.tax / p.gross : 0);

/** Passive income and costs of the brokerage accounts. */
@Injectable()
export class PayoutsService {
  constructor(
    private readonly access: Access,
    private readonly investments: InvestmentsService,
  ) {}

  /** Operations of the picked accounts seen in full, also the interest of treasury bonds counted by the app. */
  private async load(m: Member, chosen: AccountPick) {
    const scope = await this.access.scope(m);
    const accounts = await this.investments.accounts(scope);
    const full = new Set(scope.ids('broker'));
    const ids = this.investments.pick(scope, accounts, chosen).filter((id) => full.has(id));
    const data = await this.investments.load(ids, { money: chosen.money });
    return { ...data, names: new Map(accounts.map((a) => [a.id, a.name])) };
  }

  /** Every dividend and interest payment, in the picked currency or the one of its account. */
  async list(m: Member, q: PayoutsQuery) {
    const data = await this.load(m, { account: q.account, type: q.accountType, money: q.money });
    const own = !q.money || q.money === 'original';
    const items = payouts(data.ops)
      .rows.filter(
        (p) => (!q.kind || p.kind === q.kind) && (!q.from || p.date >= q.from) && (!q.to || p.date <= q.to),
      )
      .map((p) => {
        const rate = data.fx(p.currency, p.date);
        const i = p.instrumentId === null ? undefined : data.instruments.get(p.instrumentId);
        const by: Record<(typeof SORTS)[number], string | number> = {
          time: p.date,
          name: (i?.name ?? '').toLowerCase(),
          kind: p.kind,
          gross: p.gross * rate,
          tax: p.tax * rate,
          rate: rateOf(p),
        };
        return {
          by,
          row: {
            id: p.id,
            kind: p.kind,
            date: p.date,
            symbol: i?.symbol ?? null,
            name: i?.name ?? null,
            account: data.names.get(p.accountId)!,
            currency: own ? p.currency : data.currency,
            gross: round(own ? p.gross : p.gross * rate),
            tax: round(own ? p.tax : p.tax * rate),
            rate: round(rateOf(p), 4),
          },
        };
      });
    const key = q.sort.replace(/^-/, '') as (typeof SORTS)[number];
    const sign = q.sort.startsWith('-') ? -1 : 1;
    items.sort((a, b) => {
      const [x, y] = [a.by[key], b.by[key]];
      const order = typeof x === 'string' ? x.localeCompare(String(y), 'pl') : x - Number(y);
      return sign * (order || a.row.id - b.row.id);
    });
    const start = (q.page - 1) * q.pageSize;
    return {
      items: items.slice(start, start + q.pageSize).map((x) => x.row),
      total: items.length,
      /** Of the whole list, in one currency also when the rows keep their own. */
      totals: {
        currency: data.currency,
        gross: round(items.reduce((s, x) => s + Number(x.by.gross), 0)),
        tax: round(items.reduce((s, x) => s + Number(x.by.tax), 0)),
      },
      page: q.page,
      pageSize: q.pageSize,
    };
  }

  /** One year month by month, at the rate of each day. */
  async year(m: Member, year: number | undefined, chosen: AccountPick = {}) {
    const { ops, fx, currency } = await this.load(m, chosen);
    const { rows, loose } = payouts(ops);
    const years = [...new Set(rows.map((p) => yearOf(p.date)))].sort((a, b) => b - a);
    const shown = year ?? years[0] ?? yearOf(today());
    const months = Array.from({ length: 12 }, () => ({ dividend: 0, interest: 0, tax: 0 }));
    const at = (date: string) => months[Number(date.slice(5, 7)) - 1];
    for (const p of rows) {
      if (yearOf(p.date) !== shown) continue;
      const rate = fx(p.currency, p.date);
      at(p.date)[p.kind] += p.gross * rate;
      at(p.date).tax += p.tax * rate;
    }
    for (const o of loose) if (yearOf(o.date) === shown) at(o.date).tax -= o.amount * fx(o.currency, o.date);
    const sum = (k: 'dividend' | 'interest' | 'tax') => months.reduce((s, x) => s + x[k], 0);
    const [dividend, interest, tax] = [sum('dividend'), sum('interest'), sum('tax')];
    return {
      currency,
      year: shown,
      years,
      months: months.map((x) => ({
        dividend: round(x.dividend),
        interest: round(x.interest),
        tax: round(x.tax),
      })),
      dividend: round(dividend),
      interest: round(interest),
      gross: round(dividend + interest),
      tax: round(tax),
      net: round(dividend + interest - tax),
    };
  }

  /** Fees over time, by account and by security, beside the money that changed hands; tax stands apart. */
  async costs(m: Member, year: number | undefined, chosen: AccountPick = {}) {
    const { ops, fx, currency, names, instruments } = await this.load(m, chosen);
    const within = (date: string) => year === undefined || yearOf(date) === year;
    const every = costs(ops);
    const trades = ops.filter(isTurnover);
    const years = [...new Set([...every, ...trades].map((c) => yearOf(c.date)))].sort((a, b) => b - a);
    const list = every
      .filter((c) => within(c.date))
      .map((c) => ({ ...c, cost: c.amount * fx(c.currency, c.date) }));
    const traded = trades
      .filter((o) => within(o.date))
      .map((o) => ({ ...o, turnover: Math.abs(o.amount) * fx(o.currency, o.date) }));
    const total = (of: { cost: number }[]) => of.reduce((s, c) => s + c.cost, 0);
    const turnover = (of: { turnover: number }[]) => of.reduce((s, t) => s + t.turnover, 0);
    const line = (cost: number, money: number, count: number) => ({
      cost: round(cost),
      turnover: round(money),
      trades: count,
      share: money > 0 ? round(cost / money, 6) : null,
    });
    const by = <K extends 'accountId' | 'instrumentId'>(key: K) => {
      const ids = new Set([...list, ...traded].map((x) => x[key]).filter((x) => x !== null));
      return [...ids].map((id) => {
        const own = traded.filter((t) => t[key] === id);
        return {
          id: id as number,
          ...line(total(list.filter((c) => c[key] === id)), turnover(own), own.length),
        };
      });
    };
    const keys =
      year === undefined
        ? [...years].reverse().map(String)
        : Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
    const kind = (k: string, of = list) => total(of.filter((c) => c.kind === k));
    const paid = total(list);
    const tax = ops
      .filter((o) => o.type === 'tax' && within(o.date))
      .reduce((s, o) => s - o.amount * fx(o.currency, o.date), 0);
    const largest = (a: { cost: number }, b: { cost: number }) => b.cost - a.cost;
    return {
      currency,
      year: year ?? null,
      years,
      bars: keys.map((key) => {
        const own = list.filter((c) => c.date.startsWith(key));
        return {
          key,
          commission: round(kind('commission', own)),
          other: round(kind('other', own) + kind('interest', own)),
        };
      }),
      commission: round(kind('commission')),
      other: round(kind('other')),
      interest: round(kind('interest')),
      tax: round(tax),
      ...line(paid, turnover(traded), traded.length),
      accounts: by('accountId')
        .map((a) => ({ ...a, name: names.get(a.id)! }))
        .sort(largest),
      instruments: by('instrumentId')
        .map((i) => ({ ...i, name: instruments.get(i.id)!.name, symbol: instruments.get(i.id)!.symbol }))
        .sort(largest),
    };
  }
}

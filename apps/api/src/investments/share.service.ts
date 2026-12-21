import { Injectable } from '@nestjs/common';
import { Access, type Member, type Scope } from '../common/access.js';
import { round } from '../common/money.js';
import { type AccountPick, InvestmentsService, type Money } from './investments.service.js';
import { bestMonth, gainLine, marketLines, startOf, thin, timeWeightedLine, yearOf } from './share.js';

/** Points of a line on a card: enough for its shape at 1080 pixels. */
const POINTS = 260;

/**
 * Accounts a card covers: the person's own, or with `all` every account they see in full. Someone whose own
 * accounts give nothing gets the shared ones. `more`: there are accounts seen in full beyond the covered ones.
 */
export async function coverOf<T>(
  scope: Scope,
  full: number[],
  all: boolean,
  count: (ids: number[]) => Promise<T>,
  empty: (counted: T) => boolean,
) {
  const of = (ids: number[]) => full.filter((id) => ids.includes(id));
  let ids = all ? full : of(scope.own('broker'));
  let covers: 'all' | 'own' | 'shared' = all ? 'all' : 'own';
  let counted = await count(ids);
  if (!all && empty(counted)) {
    covers = 'shared';
    ids = of(scope.shared('broker'));
    counted = await count(ids);
  }
  return { covers, more: full.length > ids.length, counted };
}

@Injectable()
export class ShareService {
  constructor(
    private readonly access: Access,
    private readonly investments: InvestmentsService,
  ) {}

  /**
   * How the portfolio went, for a picture: time-weighted rates of the portfolio and of the market fund from
   * `since` (the start without it). Amounts come only with `amounts`; no names of accounts or people.
   */
  async portfolio(
    m: Member,
    {
      all = false,
      type,
      since,
      amounts = false,
    }: { all?: boolean; type?: AccountPick['type']; since?: string; amounts?: boolean },
  ) {
    const scope = await this.access.scope(m);
    const accounts = await this.investments.accounts(scope);
    const full = this.investments
      .pick(scope, accounts, { type })
      .filter((id) => scope.ids('broker').includes(id));
    const {
      covers,
      more,
      counted: s,
    } = await coverOf(
      scope,
      full,
      all,
      (ids) => this.investments.seriesOf(scope, ids, {}),
      (s) => !s.trades.length,
    );
    const from = startOf(s.dates, since);
    const dates = s.dates.slice(from);
    const own = timeWeightedLine(s, from);
    const market = marketLines(s, from);
    const kept = thin(dates.length, POINTS);
    const pick = (line: number[], digits: number) => kept.map((i) => round(line[i]!, digits));
    const gain = amounts ? gainLine(s, from) : null;
    return {
      covers,
      more,
      /** Day of the first operation and of the start of the stretch. */
      since: s.dates[0] ?? null,
      from: dates[0] ?? null,
      dates: kept.map((i) => dates[i]!),
      rate: own.length ? round(own.at(-1)!, 6) : null,
      line: pick(own, 6),
      best: bestMonth(dates, own),
      market: s.market && {
        symbol: s.market.symbol,
        name: s.market.name,
        rate: market ? round(market.line.at(-1)!, 6) : null,
        line: market ? pick(market.line, 6) : null,
      },
      amounts: gain && {
        currency: s.currency,
        result: round(gain.at(-1) ?? 0),
        gain: pick(gain, 2),
        market: market && { result: round(market.gain.at(-1)!), gain: pick(market.gain, 2) },
      },
    };
  }

  /**
   * One year of the portfolio, for a picture: the time-weighted rate of the year and of each month it has days
   * in, and how many of them had a purchase. Amounts (the change of the result, as on the results page) come
   * only with `amounts`.
   */
  async year(
    m: Member,
    {
      year,
      all = false,
      type,
      money,
      amounts = false,
    }: { year: string; all?: boolean; type?: AccountPick['type']; money?: Money; amounts?: boolean },
  ) {
    const scope = await this.access.scope(m);
    const accounts = await this.investments.accounts(scope);
    const full = this.investments
      .pick(scope, accounts, { type })
      .filter((id) => scope.ids('broker').includes(id));
    const {
      covers,
      more,
      counted: s,
    } = await coverOf(
      scope,
      full,
      all,
      (ids) => this.investments.seriesOf(scope, ids, { money }),
      (s) => !s.dates.some((d) => d.startsWith(year)),
    );
    const y = yearOf(s, year);
    return {
      covers,
      more,
      year,
      from: y?.from ?? null,
      to: y?.to ?? null,
      rate: y ? round(y.rate, 6) : null,
      months: (y?.months ?? []).map((x) => ({ month: x.month, rate: round(x.rate, 6) })),
      bought: y?.bought ?? 0,
      amounts:
        amounts && y
          ? { currency: s.currency, result: round(y.gain), months: y.months.map((x) => round(x.gain)) }
          : null,
    };
  }
}

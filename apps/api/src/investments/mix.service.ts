import { Injectable, NotFoundException } from '@nestjs/common';
import { Access, type Member, type Scope, Writes } from '../common/access.js';
import { Db } from '../db/db.service.js';
import { majorOf } from '../prices/currency.js';
import { PriceSync } from '../prices/price-sync.service.js';
import { PriceSource } from '../prices/source.js';
import { quoteOf } from './engine.js';
import { type AccountPick, type AccountView, InvestmentsService, type Money } from './investments.service.js';
import {
  ASSET_CLASSES,
  type AssetClass,
  breakdown,
  freeCash,
  classOf,
  deviation,
  type Region,
  regionOf,
  shares,
} from './mix.js';
import { today } from '../common/dates.js';
import { round } from '../common/money.js';
import { problem } from '../i18n/texts.js';

export type Plan = Record<AssetClass, number>;

@Injectable()
export class MixService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly investments: InvestmentsService,
    private readonly sync: PriceSync,
    private readonly source: PriceSource,
  ) {}

  /**
   * Classes, currencies and regions of what the accounts seen in full hold, plus their free cash when
   * the history allows it. Regions leave cash out: money on an account has no region.
   */
  async mix(m: Member, chosen: AccountPick = {}) {
    const scope = await this.access.scope(m);
    const accounts = await this.investments.accounts(scope);
    const ids = this.investments
      .pick(scope, accounts, chosen)
      .filter((id) => scope.ids('broker').includes(id));
    return (await this.count(scope, accounts, ids, chosen.money)).mix;
  }

  /**
   * The mix for a picture to share: shares only, no amounts and no names of accounts. It covers the
   * person's own accounts, or with `all` every account they see in full; someone without own holdings
   * gets the shared accounts.
   */
  async card(m: Member, { all = false, type }: { all?: boolean; type?: AccountPick['type'] }) {
    const scope = await this.access.scope(m);
    const accounts = await this.investments.accounts(scope);
    const full = this.investments
      .pick(scope, accounts, { type })
      .filter((id) => scope.ids('broker').includes(id));
    const of = (ids: number[]) => full.filter((id) => ids.includes(id));
    const own = of(scope.own('broker'));
    let covers: 'all' | 'own' | 'shared' = all ? 'all' : 'own';
    let counted = await this.count(scope, accounts, all ? full : own);
    if (!all && counted.mix.total <= 0) {
      covers = 'shared';
      counted = await this.count(scope, accounts, of(scope.shared('broker')));
    }
    const { mix, items, since, unknownCurrency } = counted;
    const cash = mix.classes.find((c) => c.key === 'cash')!.value;
    const rows = [
      ...items.map((it) => ({
        symbol: it.symbol,
        name: it.name,
        assetClass: it.assetClass,
        value: it.value,
      })),
      ...(cash > 0 ? [{ symbol: '', name: '', assetClass: 'cash' as const, value: cash }] : []),
    ];
    const positionShares = shares(rows.map((r) => r.value));
    return {
      covers,
      more: full.length > counted.ids.length,
      since,
      plan: mix.plan !== null,
      classes: mix.classes.map((c) => ({ key: c.key, share: c.share, target: c.target })),
      positions: rows.map((r, i) => ({
        symbol: r.symbol,
        name: r.name,
        assetClass: r.assetClass,
        share: positionShares[i],
      })),
      currencies: unknownCurrency ? null : mix.currencies.map((c) => ({ key: c.key, share: c.share })),
    };
  }

  private async count(scope: Scope, accounts: AccountView[], ids: number[], money?: Money) {
    const [data, notes, plan, fund] = await Promise.all([
      this.investments.load(ids, { money }),
      this.db.query<{ id: number; assetClass: AssetClass | null; region: Region | null }>(
        `SELECT instrument_id AS id, asset_class AS "assetClass", region FROM instrument_notes
         WHERE household_id = $1`,
        [scope.householdId],
      ),
      this.plan(scope.householdId),
      this.investments.benchmark(scope.householdId),
    ]);
    const { result, instruments, ops, fx } = data;
    const noted = new Map(notes.map((n) => [n.id, n]));
    const day = today();

    const held = new Map<number, number>();
    for (const h of result.holdings) {
      if (h.value > 0) held.set(h.instrumentId, (held.get(h.instrumentId) ?? 0) + h.value);
    }
    const items = [...held].map(([id, value]) => {
      const i = instruments.get(id)!;
      const note = noted.get(id);
      const assetClass = classOf(i.kind, note?.assetClass ?? null, i.name);
      return {
        instrumentId: id,
        symbol: i.symbol,
        name: i.name,
        value: round(value),
        assetClass,
        region: regionOf(i.symbol, assetClass, note?.region ?? null),
        currency: quoteOf(i),
        noted: { assetClass: note?.assetClass ?? null, region: note?.region ?? null },
      };
    });

    const cash = freeCash(accounts, ops, new Set(result.oversold), (c) => fx(c, day)).map((c) => ({
      accountId: c.account.id,
      name: c.account.name,
      currency: majorOf(c.account.currency),
      amount: c.amount === null ? null : round(c.amount),
      value: c.value === null ? null : round(c.value),
    }));
    const known = cash.filter((c) => c.value !== null && c.value > 0);

    const sums = new Map<AssetClass, number>(ASSET_CLASSES.map((c) => [c, 0]));
    for (const it of items) sums.set(it.assetClass, sums.get(it.assetClass)! + it.value);
    sums.set(
      'cash',
      known.reduce((s, c) => s + c.value!, 0),
    );
    const classShares = shares([...sums.values()]);
    const total = [...sums.values()].reduce((s, v) => s + v, 0);

    const mix = {
      currency: data.currency,
      total: round(total),
      plan,
      classes: [...sums].map(([key, value], i) => ({
        key,
        value: round(value),
        share: classShares[i],
        target: plan?.[key] ?? null,
        deviation: deviation(classShares[i], plan?.[key] ?? null),
      })),
      currencies: breakdown([
        ...items.map((it) => ({ key: it.currency ?? 'PLN', value: it.value })),
        ...known.map((c) => ({ key: c.currency, value: c.value! })),
      ]).map((r) => ({ ...r, value: round(r.value) })),
      regions: breakdown(items.map((it) => ({ key: it.region ?? 'unknown', value: it.value }))).map((r) => ({
        ...r,
        value: round(r.value),
      })),
      cash,
      instruments: items
        .sort((a, b) => b.value - a.value)
        .map((it) => ({ ...it, currency: it.currency ?? 'PLN' })),
      benchmark: fund && { symbol: fund.shown, name: fund.name, picked: fund.picked },
    };
    return {
      mix,
      ids,
      items,
      since: ops[0]?.date ?? null,
      unknownCurrency: items.some((it) => it.currency === null),
    };
  }

  async plan(householdId: number): Promise<Plan | null> {
    const row = await this.db.one<Plan>(
      'SELECT stock, fund, bond, cash FROM portfolio_plans WHERE household_id = $1 AND stock IS NOT NULL',
      [householdId],
    );
    return row ?? null;
  }

  /** null clears the plan. */
  @Writes()
  async setPlan(m: Member, plan: Plan | null) {
    await this.db.query(
      `INSERT INTO portfolio_plans (household_id, stock, fund, bond, cash) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (household_id) DO UPDATE
       SET stock = excluded.stock, fund = excluded.fund, bond = excluded.bond, cash = excluded.cash`,
      [m.householdId, plan?.stock ?? null, plan?.fund ?? null, plan?.bond ?? null, plan?.cash ?? null],
    );
  }

  /** A symbol of the price source in use; null goes back to the default fund. Prices come in the background. */
  @Writes()
  async setBenchmark(m: Member, priceSymbol: string | null) {
    let id: number | null = null;
    if (priceSymbol) {
      const symbol = priceSymbol.toUpperCase();
      const own = this.source.ourSymbolOf(symbol);
      const row = await this.db.one<{ id: number }>(
        `WITH found AS (
           SELECT id FROM instruments WHERE symbol NOT LIKE '=%' AND (source_symbol = $1 AND symbol_of = $3 OR symbol = $2) ORDER BY symbol = $2 DESC LIMIT 1
         ), made AS (
           INSERT INTO instruments (symbol, name, source_symbol, symbol_of)
           SELECT coalesce($2, $1), $1, CASE WHEN $2::text IS NULL THEN $1 END, CASE WHEN $2::text IS NULL THEN $3 END
           WHERE NOT EXISTS (SELECT 1 FROM found)
           ON CONFLICT (symbol) DO UPDATE SET symbol = excluded.symbol
           RETURNING id
         )
         SELECT id FROM found UNION ALL SELECT id FROM made`,
        [symbol, own, this.source.id],
      );
      id = row!.id;
    }
    await this.db.query(
      `INSERT INTO portfolio_plans (household_id, benchmark_id) VALUES ($1, $2)
       ON CONFLICT (household_id) DO UPDATE SET benchmark_id = excluded.benchmark_id`,
      [m.householdId, id],
    );
    void this.sync.run();
  }

  /** Class and region typed in for an instrument the household holds or held; null fields fall back. */
  @Writes()
  async setNote(
    m: Member,
    instrumentId: number,
    note: { assetClass: AssetClass | null; region: Region | null },
  ) {
    const scope = await this.access.scope(m);
    const known = await this.db.one(
      'SELECT 1 FROM broker_ops WHERE instrument_id = $1 AND account_id = ANY($2::bigint[]) LIMIT 1',
      [instrumentId, scope.ids('broker', 'full')],
    );
    if (!known) throw new NotFoundException(problem('investments.noAsset'));
    await this.db.query(
      `INSERT INTO instrument_notes (household_id, instrument_id, asset_class, region) VALUES ($1, $2, $3, $4)
       ON CONFLICT (household_id, instrument_id) DO UPDATE
       SET asset_class = excluded.asset_class, region = excluded.region`,
      [scope.householdId, instrumentId, note.assetClass, note.region],
    );
  }
}

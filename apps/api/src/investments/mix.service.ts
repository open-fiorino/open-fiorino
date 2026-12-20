import { Injectable, NotFoundException } from '@nestjs/common';
import { Access, type Member, Writes } from '../common/access.js';
import { Db } from '../db/db.service.js';
import { majorOf } from '../prices/currency.js';
import { PriceSync } from '../prices/price-sync.service.js';
import { fromYahoo } from '../prices/symbols.js';
import { quoteOf } from './engine.js';
import { type AccountPick, InvestmentsService } from './investments.service.js';
import {
  ASSET_CLASSES,
  type AssetClass,
  breakdown,
  cashOf,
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
    const [data, notes, plan, fund] = await Promise.all([
      this.investments.load(ids, { money: chosen.money }),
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
        currency: quoteOf(i) ?? 'PLN',
        noted: { assetClass: note?.assetClass ?? null, region: note?.region ?? null },
      };
    });

    const oversold = new Set(result.oversold);
    const byAccount = new Map<number, typeof ops>();
    for (const o of ops) {
      const list = byAccount.get(o.accountId) ?? [];
      list.push(o);
      byAccount.set(o.accountId, list);
    }
    const cash = accounts
      .filter((a) => byAccount.has(a.id))
      .map((a) => {
        const list = byAccount.get(a.id)!;
        const amount = cashOf(
          list,
          list.some((o) => o.instrumentId !== null && oversold.has(o.instrumentId)),
        );
        return {
          accountId: a.id,
          name: a.name,
          currency: majorOf(a.currency),
          amount: amount === null ? null : round(amount),
          value: amount === null ? null : round(amount * fx(a.currency, day)),
        };
      });
    const known = cash.filter((c) => c.value !== null && c.value > 0);

    const sums = new Map<AssetClass, number>(ASSET_CLASSES.map((c) => [c, 0]));
    for (const it of items) sums.set(it.assetClass, sums.get(it.assetClass)! + it.value);
    sums.set(
      'cash',
      known.reduce((s, c) => s + c.value!, 0),
    );
    const classShares = shares([...sums.values()]);
    const total = [...sums.values()].reduce((s, v) => s + v, 0);

    return {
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
        ...items.map((it) => ({ key: it.currency, value: it.value })),
        ...known.map((c) => ({ key: c.currency, value: c.value! })),
      ]).map((r) => ({ ...r, value: round(r.value) })),
      regions: breakdown(items.map((it) => ({ key: it.region ?? 'unknown', value: it.value }))).map((r) => ({
        ...r,
        value: round(r.value),
      })),
      cash,
      instruments: items.sort((a, b) => b.value - a.value),
      benchmark: fund && { symbol: fund.shown, name: fund.name, picked: fund.picked },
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

  /** A Yahoo Finance symbol; null goes back to the default fund. Prices come in the background. */
  @Writes()
  async setBenchmark(m: Member, yahooSymbol: string | null) {
    let id: number | null = null;
    if (yahooSymbol) {
      const symbol = yahooSymbol.toUpperCase();
      const own = fromYahoo(symbol);
      const row = await this.db.one<{ id: number }>(
        `WITH found AS (
           SELECT id FROM instruments WHERE symbol NOT LIKE '=%' AND (yahoo_symbol = $1 OR symbol = $2) ORDER BY symbol = $2 DESC LIMIT 1
         ), made AS (
           INSERT INTO instruments (symbol, name, yahoo_symbol)
           SELECT coalesce($2, $1), $1, CASE WHEN $2::text IS NULL THEN $1 END
           WHERE NOT EXISTS (SELECT 1 FROM found)
           ON CONFLICT (symbol) DO UPDATE SET symbol = excluded.symbol
           RETURNING id
         )
         SELECT id FROM found UNION ALL SELECT id FROM made`,
        [symbol, own],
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

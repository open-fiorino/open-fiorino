import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Access, type Member, Writes } from '../common/access.js';
import { today } from '../common/dates.js';
import { Db } from '../db/db.service.js';
import { problem } from '../i18n/texts.js';
import { majorOf } from '../prices/currency.js';
import { PriceSync } from '../prices/price-sync.service.js';
import { marketCurrency } from '../prices/symbols.js';

/** Prices a home types in for days the source has none: every share when there is no source. */
@Injectable()
export class TypedPrices {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly sync: PriceSync,
  ) {}

  /** In the major unit of `currency`, as they were that day. */
  async list(m: Member, instrumentId: number) {
    const currency = await this.currencyOf(m, instrumentId);
    const items = await this.db.query<{ date: string; price: number }>(
      `SELECT date, price FROM typed_prices WHERE household_id = $1 AND instrument_id = $2 ORDER BY date DESC`,
      [m.householdId, instrumentId],
    );
    return { currency, items };
  }

  /** A second price of the same day takes the place of the first. */
  @Writes()
  async set(m: Member, instrumentId: number, date: string, price: number): Promise<void> {
    if (date > today()) throw new BadRequestException(problem('investments.priceInFuture'));
    const currency = await this.currencyOf(m, instrumentId);
    await this.db.query(
      `INSERT INTO typed_prices (household_id, instrument_id, date, price, currency) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (household_id, instrument_id, date) DO UPDATE SET price = excluded.price, currency = excluded.currency`,
      [m.householdId, instrumentId, date, price, currency],
    );
    await this.changed(m, instrumentId);
  }

  @Writes()
  async remove(m: Member, instrumentId: number, date: string): Promise<void> {
    await this.currencyOf(m, instrumentId);
    await this.db.query(
      'DELETE FROM typed_prices WHERE household_id = $1 AND instrument_id = $2 AND date = $3',
      [m.householdId, instrumentId, date],
    );
    await this.changed(m, instrumentId);
  }

  /** Alerts of the home look at the prices again, and rates of a new currency are fetched. */
  private async changed(m: Member, instrumentId: number) {
    await this.db.query(
      `UPDATE price_alerts SET checked_at = NULL
       WHERE instrument_id = $2 AND fired_on IS NULL AND user_id IN (SELECT id FROM users WHERE household_id = $1)`,
      [m.householdId, instrumentId],
    );
    void this.sync.run();
  }

  /** What the price is typed in; refuses a share the person may not change, and one whose value is counted. */
  private async currencyOf(m: Member, id: number): Promise<string> {
    const scope = await this.access.scope(m);
    const row = await this.db.one<{ symbol: string; currency: string | null; traded: string }>(
      `SELECT i.symbol, i.currency, coalesce(o.currency, a.currency) AS traded
       FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
       CROSS JOIN LATERAL instrument_of($3, o.instrument_id) i
       WHERE o.instrument_id = $1 AND o.account_id = ANY($2::bigint[]) ORDER BY o.time DESC LIMIT 1`,
      [id, scope.ids('broker', 'write'), m.householdId],
    );
    if (!row) throw new NotFoundException(problem('investments.noAsset'));
    if (row.symbol.includes('@')) throw new BadRequestException(problem('investments.priceOfBond'));
    return majorOf(row.currency ?? marketCurrency(row.symbol) ?? row.traded);
  }
}

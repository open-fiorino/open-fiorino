import { Injectable, NotFoundException } from '@nestjs/common';
import { Access, type Member, Writes } from '../common/access.js';
import { addMonths, today } from '../common/dates.js';
import { round } from '../common/money.js';
import { Db } from '../db/db.service.js';
import { problem } from '../i18n/texts.js';
import { unitOf } from '../prices/currency.js';
import { isinOf } from '../prices/isin.js';
import { type Dividend, isApproximate, lastYear, missing } from './dividends.js';
import { quoteOf } from './engine.js';
import { type AccountPick, type InstrumentRow, InvestmentsService } from './investments.service.js';

type Data = Awaited<ReturnType<InvestmentsService['load']>>;
interface Known {
  dividends: Dividend[];
  approximate: boolean;
}

/** What the dividends stored with the prices say about the shares of a home. Nothing here enters its results. */
@Injectable()
export class DividendsService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly investments: InvestmentsService,
  ) {}

  async overview(m: Member, chosen: AccountPick = {}) {
    const scope = await this.access.scope(m);
    const accounts = await this.investments.accounts(scope);
    const data = await this.investments.load(this.investments.pick(scope, accounts, chosen), {
      money: chosen.money,
    });
    const known = await this.known(data);
    return {
      missing: await this.missing(data, known, new Map(accounts.map((a) => [a.id, a]))),
      estimate: this.estimate(data, known),
    };
  }

  /** The home did not get this dividend, so it is not suggested again. */
  @Writes()
  async skip(m: Member, d: { accountId: number; instrumentId: number; date: string }): Promise<void> {
    const scope = await this.access.scope(m);
    scope.need('broker', d.accountId, 'write');
    const row = await this.db.query(
      `INSERT INTO dividends_skipped (account_id, instrument_id, date)
       SELECT $1, $2, $3 WHERE EXISTS (SELECT 1 FROM broker_ops WHERE account_id = $1 AND instrument_id = $2)
       ON CONFLICT (account_id, instrument_id, date) DO UPDATE SET date = excluded.date RETURNING date`,
      [d.accountId, d.instrumentId, d.date],
    );
    if (!row.length) throw new NotFoundException(problem('investments.noAsset'));
  }

  /**
   * Dividends of the shares in `data`, by instrument: since the home's own first trade, or of the last 12 months, which
   * are stored for every share. Older ones would tell that somebody else on the server had it earlier.
   */
  private async known(data: Data): Promise<Map<number, Known>> {
    const shares = [...data.instruments.values()].filter((i) => i.kind !== 'bond');
    const [rows, isins] = await Promise.all([
      this.db.query<{ id: number; date: string; amount: number }>(
        'SELECT instrument_id AS id, date, amount FROM dividends WHERE instrument_id = ANY($1::bigint[]) ORDER BY date',
        [[...new Set(shares.map((i) => i.sourceId))]],
      ),
      this.db.query<{ symbol: string; isin: string }>(
        'SELECT symbol, isin FROM isin_symbols WHERE symbol = ANY($1::text[])',
        [shares.map((i) => i.symbol)],
      ),
    ]);
    const isinBySymbol = new Map(isins.map((i) => [i.symbol, i.isin]));
    const year = addMonths(today(), -12);
    return new Map(
      shares.map((i) => {
        const first = data.ops.find((o) => o.instrumentId === i.id && o.quantity)?.date ?? year;
        const unit = unitOf(i.currency ?? 'PLN');
        return [
          i.id,
          {
            dividends: rows
              .filter((r) => r.id === i.sourceId && (r.date > year || r.date >= first))
              .map((r) => ({ date: r.date, amount: r.amount * unit })),
            approximate: isApproximate(
              i.yahooSymbol ?? i.symbol,
              isinOf(i.symbol) ?? isinBySymbol.get(i.symbol) ?? null,
            ),
          },
        ];
      }),
    );
  }

  private async missing(
    data: Data,
    known: Map<number, Known>,
    accounts: Map<number, { name: string; currency: string; canChange: boolean }>,
  ) {
    const skipped = await this.db.query<{ key: string }>(
      `SELECT account_id || '|' || instrument_id || '|' || date AS key FROM dividends_skipped WHERE account_id = ANY($1::bigint[])`,
      [[...accounts.keys()]],
    );
    const hidden = new Set(skipped.map((s) => s.key));
    return [...known]
      .flatMap(([id, k]) => {
        const i = data.instruments.get(id)!;
        return missing(data.ops, i, k.dividends, today())
          .filter(
            (d) => accounts.get(d.accountId)?.canChange && !hidden.has(`${d.accountId}|${id}|${d.date}`),
          )
          .map((d) => {
            const account = accounts.get(d.accountId)!;
            const currency = quoteOf(i) ?? account.currency;
            return {
              ...d,
              instrumentId: id,
              symbol: i.symbol,
              name: i.name,
              account: account.name,
              currency,
              approximate: k.approximate,
              /** Before tax in the currency of the account; null when the person has to type what they got. */
              amount: k.approximate
                ? null
                : round((d.total * data.fx(currency, d.date)) / data.fx(account.currency, d.date)),
              accountCurrency: account.currency,
            };
          });
      })
      .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, 'pl'));
  }

  /** The dividends of the last 12 months once more, for the shares held now. */
  private estimate(data: Data, known: Map<number, Known>) {
    const held = new Map<number, number>();
    for (const h of data.result.holdings)
      if (h.quantity > 0) held.set(h.instrumentId, (held.get(h.instrumentId) ?? 0) + h.quantity);
    const shares = [...held].flatMap(([id, quantity]) => {
      const i = data.instruments.get(id)!;
      return known.has(id) ? [{ i, quantity, ...known.get(id)! }] : [];
    });
    const unknown = (i: InstrumentRow) => i.priceStatus !== 'ok';
    const items = shares
      .filter((s) => !unknown(s.i))
      .map(({ i, quantity, dividends, approximate }) => {
        const each = lastYear(dividends, today());
        return {
          instrumentId: i.id,
          symbol: i.symbol,
          name: i.name,
          perShare: round(each, 4),
          perShareCurrency: quoteOf(i) ?? 'PLN',
          total: round(quantity * each * data.fx(quoteOf(i) ?? 'PLN', today())),
          approximate,
        };
      })
      .filter((s) => s.total > 0)
      .sort((a, b) => b.total - a.total);
    return {
      currency: data.currency,
      total: round(items.reduce((s, x) => s + x.total, 0)),
      items,
      /** Shares the price source does not know, so neither their dividends. */
      unknown: shares.filter((s) => unknown(s.i)).map((s) => s.i.name),
      held: shares.length,
    };
  }
}

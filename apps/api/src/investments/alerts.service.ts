import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Access, type Member, personal, type Scope } from '../common/access.js';
import { daysBetween, today } from '../common/dates.js';
import { round } from '../common/money.js';
import { Db } from '../db/db.service.js';
import { problem, tr } from '../i18n/texts.js';
import { majorOf, unitOf } from '../prices/currency.js';
import { type Direction, firedBy, past, priceNow } from './alerts.js';
import { quoteOf } from './engine.js';
import { InvestmentsService, STALE_DAYS } from './investments.service.js';

/** Alerts of one person. */
const MOST = 100;

interface Row {
  id: number;
  instrumentId: number;
  direction: Direction;
  price: number;
  made: string;
  firedOn: string | null;
  firedClose: number | null;
}
const COLUMNS = `a.id, a.instrument_id AS "instrumentId", a.direction, a.price, a.made, a.fired_on AS "firedOn",
  a.fired_close AS "firedClose"`;

export interface FiredAlert extends Row {
  name: string;
  currency: string | null;
  firedOn: string;
  firedClose: number;
}

/** Prices a person waits for, of shares they see at home. They belong to the person alone. */
@Injectable()
export class AlertsService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly investments: InvestmentsService,
  ) {}

  /** The alerts of one share, with its last close to compare. */
  async list(m: Member, instrumentId: number) {
    const scope = await this.access.scope(m);
    const share = await this.share(scope, instrumentId);
    await this.check(scope, instrumentId);
    const rows = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM price_alerts a WHERE a.instrument_id = $2 AND ${personal('a.user_id', '$1')} ORDER BY a.id`,
      [m.id, instrumentId],
    );
    return {
      currency: share.currency,
      last: share.last,
      /** Closes stopped coming or never came, so an alert waits for them. */
      waits: share.stale,
      items: rows.map((r) => ({
        id: r.id,
        direction: r.direction,
        price: r.firedOn ? r.price : priceNow(r, share.splits),
        firedOn: r.firedOn,
        firedClose: r.firedClose,
      })),
    };
  }

  async create(m: Member, instrumentId: number, a: { direction: Direction; price: number }) {
    const scope = await this.access.scope(m);
    const share = await this.share(scope, instrumentId);
    if (share.last && !share.stale && past(a.direction, share.last.close, a.price)) {
      const message = tr('investments.alertAlready');
      throw new BadRequestException({
        message,
        code: 'investments.alertAlready',
        fields: { price: message },
      });
    }
    const row = await this.db.one<{ id: number }>(
      `INSERT INTO price_alerts (user_id, instrument_id, direction, price, made)
       SELECT $1, $2, $3, $4, $5 WHERE (SELECT count(*) FROM price_alerts WHERE user_id = $1) < ${MOST} RETURNING id`,
      [m.id, instrumentId, a.direction, a.price, today()],
    );
    if (!row) throw new ConflictException(problem('investments.tooManyAlerts'));
    return row;
  }

  async remove(m: Member, id: number): Promise<void> {
    const gone = await this.db.query(
      `DELETE FROM price_alerts WHERE id = $2 AND ${personal('user_id', '$1')} RETURNING id`,
      [m.id, id],
    );
    if (!gone.length) throw new NotFoundException(problem('investments.noAlert'));
  }

  /** Alerts that fired, of shares the person still sees. */
  async fired(scope: Scope): Promise<FiredAlert[]> {
    await this.check(scope);
    const rows = await this.db.query<FiredAlert>(
      `SELECT ${COLUMNS}, i.name, i.currency FROM price_alerts a
       CROSS JOIN LATERAL instrument_of($3, a.instrument_id) i
       WHERE ${personal('a.user_id', '$1')} AND a.fired_on IS NOT NULL AND ${SEEN} ORDER BY a.fired_on, a.id`,
      [scope.member.id, scope.whole.ids('broker'), scope.householdId],
    );
    return rows.map((r) => ({ ...r, currency: r.currency && majorOf(r.currency) }));
  }

  /** Compares the waiting alerts with closes fetched since the last time; one that fires is kept as it was then. */
  private async check(scope: Scope, instrumentId?: number): Promise<void> {
    const accounts = scope.whole.ids('broker');
    if (!accounts.length) return;
    const waiting = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM price_alerts a
       CROSS JOIN LATERAL instrument_of($3, a.instrument_id) i JOIN instruments s ON s.id = i.source_id
       WHERE ${personal('a.user_id', '$1')} AND a.fired_on IS NULL AND ${SEEN}
         AND ($4::bigint IS NULL OR a.instrument_id = $4) AND (a.checked_at IS NULL OR s.synced_at > a.checked_at)`,
      [scope.member.id, accounts, scope.householdId, instrumentId ?? null],
    );
    for (const id of new Set(waiting.map((a) => a.instrumentId))) {
      const share = await this.share(scope, id);
      for (const a of waiting.filter((x) => x.instrumentId === id)) {
        const hit = firedBy(a, share.closes, share.splits);
        await this.db.query(
          hit
            ? `UPDATE price_alerts SET checked_at = now(), fired_on = $2, fired_close = $3, price = $4
               WHERE id = $1 AND fired_on IS NULL`
            : 'UPDATE price_alerts SET checked_at = now() WHERE id = $1',
          hit ? [a.id, hit.date, hit.close, priceNow(a, share.splits)] : [a.id],
        );
      }
    }
  }

  /** Closes of one share in its own currency, the way its screen shows them; only of accounts seen in full. */
  private async share(scope: Scope, id: number) {
    const { instruments } = await this.investments.load(scope.whole.ids('broker'), { instrumentId: id });
    const i = instruments.get(id);
    if (!i) throw new NotFoundException(problem('investments.noAsset'));
    // The value of a treasury bond is counted, not quoted.
    if (i.symbol.includes('@')) throw new BadRequestException(problem('investments.alertNoQuotes'));
    const unit = i.currency ? unitOf(i.currency) : 1;
    const closes = i.prices.map((p) => ({ date: p.date, close: round(p.close * unit, 4) }));
    const last = closes.at(-1) ?? null;
    return {
      currency: quoteOf(i),
      closes,
      splits: i.splits,
      last,
      stale: !last || daysBetween(last.date, today()) > STALE_DAYS,
    };
  }
}

/** SQL: somebody traded the share of alert `a` on one of accounts `$2`. */
const SEEN = `EXISTS (SELECT 1 FROM broker_ops o WHERE o.instrument_id = a.instrument_id AND o.account_id = ANY($2::bigint[]))`;

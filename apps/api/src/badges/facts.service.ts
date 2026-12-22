import { Injectable } from '@nestjs/common';
import { normalizeText } from '../bank/engine.js';
import { Access, countedTx, inPln, type Member, type Role, type Scope, seenTx } from '../common/access.js';
import { addDays, shiftMonth, today } from '../common/dates.js';
import { Db } from '../db/db.service.js';
import { EnvelopesService } from '../envelopes/envelopes.service.js';
import { valuate } from '../investments/engine.js';
import { InvestmentsService, pnlOf } from '../investments/investments.service.js';
import { type AssetClass, classOf } from '../investments/mix.js';
import { ownTransfers } from '../investments/paid-in.js';
import { LoansService } from '../loans/loans.service.js';
import { FxRates } from '../prices/fx.js';
import { type BankHistory, balanceAt, investAt, knownSince } from '../reports/engine.js';
import { ReliefService } from '../tax/relief.service.js';
import { lastDay, monthOf, monthsBetween } from './months.js';
import { type LoanFacts, owed } from './moments-debts.js';
import { amountAt } from '../envelopes/engine.js';
import type { HomeFacts, Jar, Moved, PersonFacts } from './moments-home.js';
import type { Asset, InvestingFacts } from './moments-investing.js';

export interface Person {
  id: number;
  role: Role;
  since: string;
}

/** Gold and other metals by the name of the fund; not mines, not banks with gold in their name. */
const METAL = /\b(gold|silver|platinum|palladium|precious metals?|zlot\w*|srebr\w*)\b/;
const NOT_METAL = /\b(min(e|es|ers|ing)|producers?|sachs|bank|royalt\w+)\b/;
export const isMetal = (assetClass: AssetClass, name: string) => {
  const plain = normalizeText(name);
  return assetClass === 'fund' && METAL.test(plain) && !NOT_METAL.test(plain);
};

/** Reads what the rules, moments and streaks need, with the calculations the screens use. */
@Injectable()
export class BadgeFacts {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
    private readonly investments: InvestmentsService,
    private readonly loans: LoansService,
    private readonly envelopes: EnvelopesService,
    private readonly relief: ReliefService,
    private readonly rates: FxRates,
  ) {}

  people(householdId: number): Promise<Person[]> {
    return this.db.query<Person>(
      `SELECT id, role, created_at::date::text AS since FROM users
       WHERE household_id = $1 AND disabled_at IS NULL ORDER BY id`,
      [householdId],
    );
  }

  /** Accounts every adult of the home sees in full: what the home earns must not tell of any other. */
  async common(householdId: number, people: Person[]): Promise<Scope | null> {
    const adults = people.filter((p) => p.role !== 'child').toSorted((a, b) => order(a.role) - order(b.role));
    const scopes = await Promise.all(
      adults.map((p) => this.access.scope({ id: p.id, role: p.role, householdId, whose: null })),
    );
    const [first, ...others] = scopes;
    return first ? first.seenByAll(others) : null;
  }

  async home(
    scope: Scope,
    people: Person[],
    keptBefore: ReadonlySet<string>,
  ): Promise<{ facts: HomeFacts; loans: LoanFacts[]; onTime: string[] }> {
    const day = today();
    const { householdId, member } = scope;
    const bank = scope.home();
    const [accounts, days, months, plans, jars, outcomes, invest] = await Promise.all([
      this.db.query<{
        id: number;
        currency: string;
        balance: number | null;
        balanceDate: string | null;
        name: string;
      }>(
        `SELECT id, currency, balance, balance_date::text AS "balanceDate", name FROM bank_accounts
         WHERE id = ANY($1::bigint[])`,
        [bank],
      ),
      this.db.query<{ accountId: number; date: string; amount: number }>(
        `SELECT account_id AS "accountId", date, sum(amount) AS amount FROM ${seenTx('$2')} t
         WHERE account_id = ANY($1::bigint[]) GROUP BY 1, 2 ORDER BY 2`,
        [bank, member.id],
      ),
      this.months(bank, member.id, day),
      this.db.query<{ month: string }>(
        `SELECT DISTINCT to_char(p.month, 'YYYY-MM') AS month FROM envelope_plans p
         JOIN envelopes e ON e.id = p.envelope_id WHERE e.household_id = $1 AND p.month <= $2::date ORDER BY 1`,
        [householdId, day],
      ),
      this.jars(householdId),
      this.loans.outcomes(scope),
      this.investments.load(scope.ids('broker'), {}),
    ]);

    const unknown = plans.map((p) => p.month).filter((m) => !keptBefore.has(m) && m < monthOf(day));
    const now = await this.envelopes.kept(scope, unknown);
    const kept: HomeFacts['plans'] = plans.map(({ month }) => ({
      month,
      kept: keptBefore.has(month) || now.has(month),
    }));

    const loans: LoanFacts[] = outcomes.map(({ loan, plain, overpaid, rates }) => ({
      amount: loan.amount,
      from: loan.signed ?? loan.payouts[0]?.date ?? `${shiftMonth(monthOf(loan.firstDue), -1)}-01`,
      rows: loan.rows,
      plain,
      overpaid,
      rates: loan.rateType === 'fixed' ? rates : [],
      rate: loan.rate,
    }));
    const wealth = await this.wealth(accounts, days, invest.result.points, day);

    return {
      loans,
      onTime: await this.onTime(scope, day),
      facts: {
        today: day,
        people: people.map((p) => ({ id: p.id, since: p.since })),
        months,
        plans: kept,
        jars: jars.map(({ made, target, initial, moves }) => ({
          made,
          initial,
          moves,
          target: target ?? Infinity,
        })),
        wealth,
        debts: Object.fromEntries(
          wealth.map((w) => [w.day, loans.reduce((s, l) => s + (l.from <= w.day ? owed(l, w.day) : 0), 0)]),
        ),
      },
    };
  }

  /** Income and spending of full months covered by transactions, oldest first. */
  private async months(bank: number[], viewer: number, day: string): Promise<HomeFacts['months']> {
    if (!bank.length) return [];
    const [sums, span] = await Promise.all([
      this.db.query<{ month: string; income: number; expenses: number }>(
        `SELECT to_char(t.date, 'YYYY-MM') AS month, coalesce(sum(${inPln('t', '$2')}) FILTER (WHERE t.amount > 0), 0) AS income,
                coalesce(sum(-${inPln('t', '$2')}) FILTER (WHERE t.amount < 0), 0) AS expenses
         FROM ${countedTx('$2')} t WHERE t.account_id = ANY($1::bigint[]) AND NOT t.transfer GROUP BY 1 ORDER BY 1`,
        [bank, viewer],
      ),
      this.db.first<{ from: string | null; to: string | null }>(
        'SELECT min(date)::text AS from, max(date)::text AS to FROM bank_tx WHERE account_id = ANY($1::bigint[])',
        [bank],
      ),
    ]);
    const { from, to } = span;
    if (!from || !to) return [];
    return sums.filter(({ month: m }) => {
      const end = lastDay(m);
      // The first days of a month and the last ones may have no transaction at all.
      return from <= `${m}-05` && end < day && to >= addDays(end, -5);
    });
  }

  private async wealth(
    accounts: {
      id: number;
      name: string;
      currency: string;
      balance: number | null;
      balanceDate: string | null;
    }[],
    days: { accountId: number; date: string; amount: number }[],
    points: Parameters<typeof pnlOf>[0][],
    day: string,
  ): Promise<HomeFacts['wealth']> {
    const history: (BankHistory & { currency: string })[] = accounts.flatMap((a) =>
      a.balance === null || a.balanceDate === null
        ? []
        : [
            {
              id: a.id,
              name: a.name,
              currency: a.currency,
              balance: a.balance,
              balanceDate: a.balanceDate,
              days: days.filter((d) => d.accountId === a.id),
            },
          ],
    );
    const since = [days[0]?.date, points[0]?.date, ...history.map((h) => h.balanceDate)]
      .filter((d): d is string => !!d)
      .sort()[0];
    if (!since) return [];
    const rate = await this.rates.load(
      history.map((h) => h.currency),
      true,
    );
    const known = history.map((h) => ({ h, from: knownSince(h) }));
    const invested = points.map((p) => ({ date: p.date, value: p.value, pnl: 0 }));
    return monthsBetween(monthOf(since), monthOf(day)).map((month) => {
      const at = lastDay(month) < day ? lastDay(month) : day;
      let bank: number | null = null;
      for (const { h, from } of known) {
        const r = rate(h.currency, at);
        // An account not known yet can only add to the sum.
        if (r === null || (from !== null && at < from)) continue;
        bank = (bank ?? 0) + balanceAt(h, at) * r;
      }
      return { month, day: at, bank, invested: investAt(invested, at).value };
    });
  }

  /** Finished months in which every installment known to be due was paid at most three days late. */
  private async onTime(scope: Scope, day: string): Promise<string[]> {
    const due = await this.loans.installments(scope, '2000-01-01', addDays(`${monthOf(day)}-01`, -1));
    if (!due.length) return [];
    const paid = new Map(
      (
        await this.db.query<{ id: number; date: string }>(
          'SELECT id, date FROM bank_tx WHERE id = ANY($1::bigint[])',
          [due.flatMap((d) => d.txId ?? [])],
        )
      ).map((t) => [t.id, t.date]),
    );
    const good = (d: (typeof due)[number]) => {
      const on = d.txId === null ? undefined : paid.get(d.txId);
      return on !== undefined && on <= addDays(d.date, 3);
    };
    const months = Map.groupBy(due, (d) => monthOf(d.date));
    return [...months].filter(([, all]) => all.every(good)).map(([m]) => m);
  }

  /** Jars of the home with every move of money. The monthly amounts come on the first day, from nobody in person. */
  private async jars(householdId: number) {
    const day = today();
    const [jars, moves, plans, [home]] = await Promise.all([
      this.db.query<
        Omit<Jar, 'moves' | 'target'> & {
          id: number;
          target: number | null;
          start: string;
          userId: number | null;
        }
      >(
        `SELECT id, created_at::date::text AS made, target, initial, to_char(start, 'YYYY-MM') AS start,
                user_id AS "userId" FROM jars WHERE household_id = $1`,
        [householdId],
      ),
      this.db.query<{ jarId: number; date: string; amount: number; by: number | null }>(
        `SELECT d.jar_id AS "jarId", d.date, d.amount, d.user_id AS by FROM jar_deposits d
         JOIN jars j ON j.id = d.jar_id WHERE j.household_id = $1
         UNION ALL
         SELECT to_jar, created_at::date, amount, user_id FROM envelope_moves
         WHERE household_id = $1 AND to_jar IS NOT NULL
         UNION ALL
         SELECT from_jar, created_at::date, -amount, user_id FROM envelope_moves
         WHERE household_id = $1 AND from_jar IS NOT NULL ORDER BY 2`,
        [householdId],
      ),
      this.db.query<{ jarId: number; month: string; amount: number }>(
        `SELECT p.jar_id AS "jarId", to_char(p.month, 'YYYY-MM') AS month, p.amount FROM jar_plans p
         JOIN jars j ON j.id = p.jar_id WHERE j.household_id = $1`,
        [householdId],
      ),
      this.db.query<{ start: string | null }>(
        `SELECT to_char(plan_from, 'YYYY-MM') AS start FROM households WHERE id = $1`,
        [householdId],
      ),
    ]);
    return jars.map((j) => {
      const own: Moved[] = moves.filter((m) => m.jarId === j.id);
      const set = plans.filter((p) => p.jarId === j.id);
      const first = home?.start && home.start > j.start ? home.start : j.start;
      for (let m = first; m <= monthOf(day); m = shiftMonth(m, 1)) {
        const amount = amountAt(set, m);
        if (amount > 0) own.push({ date: `${m}-01`, amount, by: null });
      }
      return { ...j, moves: own.toSorted((a, b) => a.date.localeCompare(b.date)) };
    });
  }

  /** One person: money only from accounts they own. `saved`: months in which they put something aside. */
  async person(m: Member): Promise<{ facts: PersonFacts; saved: string[] }> {
    const scope = await this.access.scope({ ...m, whose: null });
    const day = today();
    const bank = scope.own('bank').filter((id) => !scope.isBusiness(id));
    const [me, jars, months, deposits] = await Promise.all([
      this.db.first<{ since: string }>('SELECT created_at::date::text AS since FROM users WHERE id = $1', [
        m.id,
      ]),
      this.jars(m.householdId),
      this.months(bank, m.id, day),
      this.deposits(scope.own('broker')),
    ]);
    const inJars = jars.flatMap((j) => j.moves.filter((d) => d.by === m.id && d.amount > 0));
    const setAside = [...inJars, ...deposits].map(({ date, amount }) => ({ date, amount }));
    return {
      facts: {
        today: day,
        child: m.role === 'child',
        since: me.since,
        jars: jars
          .filter((j) => j.userId === m.id)
          .map((j) => ({
            firstDeposit: j.initial > 0 ? j.made : (j.moves.find((d) => d.amount > 0)?.date ?? null),
          })),
        setAside,
      },
      saved: [
        ...new Set([
          ...setAside.map((s) => monthOf(s.date)),
          ...months.filter((x) => x.income > x.expenses).map((x) => x.month),
        ]),
      ],
    };
  }

  /** Own money paid to a broker from outside, in zloty; not from the employer or the state. */
  private async deposits(broker: number[]) {
    const ops = await this.db.query<{
      accountId: number;
      type: string;
      date: string;
      amount: number;
      currency: string;
      wrapper: string;
      payer: string | null;
    }>(
      `SELECT o.account_id AS "accountId", o.type, o.time::date::text AS date, o.amount, a.currency, a.wrapper, o.payer
       FROM broker_ops o JOIN broker_accounts a ON a.id = o.account_id
       WHERE o.account_id = ANY($1::bigint[]) AND o.type IN ('deposit', 'withdrawal') ORDER BY o.time, o.id`,
      [broker],
    );
    const rate = await this.rates.load(
      ops.map((o) => o.currency),
      true,
    );
    const moved = ownTransfers(ops, (c, d) => rate(c, d) ?? 0);
    return ops.flatMap((o) => {
      const r = rate(o.currency, o.date);
      if (o.type !== 'deposit' || o.amount <= 0 || moved.has(o) || r === null) return [];
      if (o.payer === 'employer' || o.payer === 'state') return [];
      return [{ date: o.date, amount: o.amount * r, wrapper: o.wrapper }];
    });
  }

  /** Null without an account of their own at a broker. */
  async investing(m: Member): Promise<InvestingFacts | null> {
    const scope = await this.access.scope({ ...m, whose: m.id });
    const ids = scope.own('broker');
    if (!ids.length) return null;
    const day = today();
    const [data, accounts, notes, prices, deposits] = await Promise.all([
      this.investments.load(ids, {}),
      this.db.query<{ wrapper: string }>('SELECT wrapper FROM broker_accounts WHERE id = ANY($1::bigint[])', [
        ids,
      ]),
      this.db.query<{ id: number; assetClass: AssetClass | null }>(
        'SELECT instrument_id AS id, asset_class AS "assetClass" FROM instrument_notes WHERE household_id = $1',
        [m.householdId],
      ),
      this.db.query<{ year: number; value: number }>(
        `SELECT left(month, 4)::int AS year, value FROM price_index WHERE month LIKE '%-12'`,
      ),
      this.deposits(ids),
    ]);
    const { result, instruments, ops, fx } = data;
    const noted = new Map(notes.map((n) => [n.id, n]));
    const assets = new Map<number, Asset>();
    const byInstrument = Map.groupBy(
      ops.filter((o) => o.instrumentId !== null),
      (o) => o.instrumentId!,
    );
    for (const [id, own] of byInstrument) {
      const i = instruments.get(id)!;
      const assetClass = classOf(i.kind, noted.get(id)?.assetClass ?? null, i.name);
      const line = valuate(own, new Map([[id, i]]), fx, day);
      const ends = new Map<string, { month: string; value: number; cost: number }>();
      for (const p of line.points)
        ends.set(monthOf(p.date), {
          month: monthOf(p.date),
          value: p.value - p.stated,
          cost: p.cost - p.stated,
        });
      assets.set(id, {
        assetClass,
        metal: isMetal(assetClass, i.name),
        months: [...ends.values()].filter((e) => e.value > 0.005),
        lots: line.holdings.flatMap((h) => h.lots.map((l) => ({ date: l.date }))),
      });
    }
    const redeemed = new Set(ops.filter((o) => o.redemption).map((o) => o.id));
    const waiting = [...instruments.values()].some((i) => i.priceStatus === 'pending');
    return {
      today: day,
      accounts,
      whole: !waiting && !result.oversold.length,
      waiting,
      gaps: result.oversold.length > 0 || (result.points[0]?.stated ?? 0) > 0.005,
      days: result.points.map((p) => ({
        date: p.date,
        value: p.value,
        pnl: pnlOf(p, 'total'),
        stated: p.stated,
      })),
      trades: result.trades.map((t) => ({
        date: t.date,
        type: t.type,
        assetClass: assets.get(t.instrumentId)?.assetClass ?? 'stock',
        redemption: redeemed.has(t.id),
      })),
      assets: [...assets.values()],
      dividend: ops.find((o) => o.type === 'dividend' && o.amount > 0)?.date ?? null,
      deposits,
      limits: await this.limits(m, day),
      prices: Object.fromEntries(prices.map((p) => [p.year, p.value])),
    };
  }

  private async limits(m: Member, day: string): Promise<InvestingFacts['limits']> {
    const out: InvestingFacts['limits'] = [];
    for (const year of this.relief.years().filter((y) => y <= Number(day.slice(0, 4)))) {
      const me = (await this.relief.year({ ...m, whose: m.id }, year, day)).people.find((p) => p.id === m.id);
      for (const kind of ['ike', 'ikze'] as const) {
        const state = me?.[kind];
        if (state?.accounts.length) out.push({ year, kind, paid: state.paid, limit: state.limit });
      }
    }
    return out;
  }
}

const order = (r: Role) => ['owner', 'importer', 'viewer', 'child'].indexOf(r);
